// ICE server config for WebRTC calling (Voice/Video/Group calls, Screen Sharing).
//
// STUN servers (for discovering your public IP/port) are free and public — no account needed.
// TURN servers (for relaying media when a direct P2P connection is blocked by strict NAT/firewalls,
// e.g. many corporate or mobile networks) DO need either:
//   (a) a self-hosted Coturn server (free, but you run the infrastructure), or
//   (b) a managed TURN provider like Twilio Network Traversal Service or Xirsys (paid, account needed).
//
// TODO(you): Once you have TURN credentials, set these env vars and the server config below
// will automatically include them. Until then, calls will work on most home/office networks
// (STUN-only is usually fine) but may fail to connect on networks with symmetric NAT.
//
//   TURN_URL=turn:your-turn-server.com:3478
//   TURN_USERNAME=your-username
//   TURN_CREDENTIAL=your-credential
//
// Self-hosting Coturn (free, no account needed) — see backend/docker/coturn/README.md for a
// ready-to-use docker-compose snippet.

export function getIceServers() {
  const iceServers = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ];

  if (process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }

  return iceServers;
}

export const MAX_GROUP_CALL_PARTICIPANTS = 8; // mesh P2P gets expensive above this — see note in README
