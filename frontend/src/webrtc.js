// Manages WebRTC peer connections for a single active call.
// Uses a full-mesh topology (every participant connects directly to every other
// participant) — simple and works great up to ~6-8 people (see MAX_GROUP_CALL_PARTICIPANTS
// in backend/config/webrtc.js). Beyond that, an SFU (e.g. mediasoup, LiveKit) is needed
// so each client only uploads once instead of once-per-participant — noted as a TODO
// for anyone scaling this past small group calls.

import { VideoEffectsProcessor } from "./videoEffects.js";

export class CallManager {
  constructor({ socket, callId, iceServers, onRemoteStream, onParticipantLeft, onLocalStream }) {
    this.socket = socket;
    this.callId = callId;
    this.iceServers = iceServers;
    this.onRemoteStream = onRemoteStream;
    this.onParticipantLeft = onParticipantLeft;
    this.onLocalStream = onLocalStream;

    this.localStream = null;
    this.screenStream = null;
    this.isScreenSharing = false;
    this.peers = new Map(); // userId -> RTCPeerConnection
    this.pendingIce = new Map(); // userId -> RTCIceCandidateInit[]
  }

  async startLocalMedia(callType) {
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === "video",
      });
    } catch (err) {
      // Fallback to audio-only if a video device is unavailable or blocked
      if (callType === "video") {
        this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } else {
        throw err;
      }
    }
    this.onLocalStream?.(this.localStream);
    return this.localStream;
  }

  _createPeerConnection(remoteUserId) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });

    this.localStream?.getTracks().forEach((track) => pc.addTrack(track, this.localStream));

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.socket.emit("webrtc:ice-candidate", { callId: this.callId, toUserId: remoteUserId, candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      this.onRemoteStream?.(remoteUserId, e.streams[0]);
    };

    pc.onconnectionstatechange = () => {
      if (["disconnected", "failed", "closed"].includes(pc.connectionState)) {
        this._cleanupPeer(remoteUserId);
      }
    };

    this.peers.set(remoteUserId, pc);
    return pc;
  }

  // Call for each existing participant when I join a call (I am the "offerer" to them).
  async connectTo(remoteUserId) {
    const pc = this.peers.get(remoteUserId) || this._createPeerConnection(remoteUserId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.socket.emit("webrtc:offer", { callId: this.callId, toUserId: remoteUserId, sdp: offer });
  }

  async _flushIce(userId) {
    const pc = this.peers.get(userId);
    const queued = this.pendingIce.get(userId);
    if (!pc || !pc.remoteDescription || !queued?.length) return;
    this.pendingIce.delete(userId);
    for (const c of queued) {
      try { await pc.addIceCandidate(new RTCIceCandidate(c)); }
      catch (e) { console.warn("Failed to add queued ICE candidate", e); }
    }
  }

  // Called when a new participant joins and sends me an offer (I am the "answerer").
  async handleOffer(fromUserId, sdp) {
    const pc = this.peers.get(fromUserId) || this._createPeerConnection(fromUserId);
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    await this._flushIce(fromUserId);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.socket.emit("webrtc:answer", { callId: this.callId, toUserId: fromUserId, sdp: answer });
  }

  async handleAnswer(fromUserId, sdp) {
    const pc = this.peers.get(fromUserId);
    if (pc) {
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this._flushIce(fromUserId);
    }
  }

  async handleIceCandidate(fromUserId, candidate) {
    if (!candidate) return;
    const pc = this.peers.get(fromUserId);
    if (!pc || !pc.remoteDescription) {
      const list = this.pendingIce.get(fromUserId) || [];
      list.push(candidate);
      this.pendingIce.set(fromUserId, list);
      return;
    }
    try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); }
    catch (e) { console.warn("Failed to add ICE candidate", e); }
  }

  toggleMute() {
    const track = this.localStream?.getAudioTracks()?.[0];
    if (track) track.enabled = !track.enabled;
    return track ? !track.enabled : false; // returns "isMuted"
  }

  toggleCamera() {
    const track = this.localStream?.getVideoTracks()?.[0];
    if (track) track.enabled = !track.enabled;
    return track ? !track.enabled : false; // returns "isCameraOff"
  }

  // Swaps the outgoing video track for one produced by VideoEffectsProcessor
  // (color filter / background blur-replace / face filter) — same replaceTrack
  // mechanism startScreenShare() uses, so remote peers need no changes at all.
  async applyVideoEffect(effectId) {
    const rawTrack = this.localStream?.getVideoTracks()?.[0];
    if (!rawTrack) throw new Error("Camera isn't on");

    if (effectId === "none") { this.clearVideoEffect(); return; }

    if (!this.effectsProcessor) {
      this.effectsProcessor = new VideoEffectsProcessor(this.localStream);
      this.effectsStream = await this.effectsProcessor.start();
    }
    await this.effectsProcessor.setEffect(effectId);

    const processedTrack = this.effectsStream.getVideoTracks()[0];
    this.peers.forEach((pc) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) sender.replaceTrack(processedTrack);
    });
    this.onLocalStream?.(this.effectsStream);
  }

  clearVideoEffect() {
    if (!this.effectsProcessor) return;
    this.effectsProcessor.stop();
    this.effectsProcessor = null;
    this.effectsStream = null;

    const rawTrack = this.localStream?.getVideoTracks()?.[0];
    this.peers.forEach((pc) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender && rawTrack) sender.replaceTrack(rawTrack);
    });
    this.onLocalStream?.(this.localStream);
  }

  async startScreenShare() {
    this.screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    const screenTrack = this.screenStream.getVideoTracks()[0];

    // Replace the outgoing video track on every peer connection with the screen track.
    this.peers.forEach((pc) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) sender.replaceTrack(screenTrack);
    });

    screenTrack.onended = () => this.stopScreenShare();
    this.isScreenSharing = true;
    this.socket.emit("call:screenshare-start", { callId: this.callId });
    return this.screenStream;
  }

  stopScreenShare() {
    const cameraTrack = this.localStream?.getVideoTracks()?.[0];
    this.peers.forEach((pc) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video" || s.track === null);
      if (sender && cameraTrack) sender.replaceTrack(cameraTrack);
    });
    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.screenStream = null;
    this.isScreenSharing = false;
    this.socket.emit("call:screenshare-stop", { callId: this.callId });
  }

  _cleanupPeer(userId) {
    const pc = this.peers.get(userId);
    pc?.close();
    this.peers.delete(userId);
    this.pendingIce.delete(userId);
    this.onParticipantLeft?.(userId);
  }

  endCall() {
    this.peers.forEach((pc) => pc.close());
    this.peers.clear();
    this.pendingIce.clear();
    this.effectsProcessor?.stop();
    this.effectsProcessor = null;
    this.effectsStream = null;
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.socket.emit("call:end", { callId: this.callId });
  }
}
