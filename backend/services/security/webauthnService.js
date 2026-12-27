// Real WebAuthn (the standard behind Face ID / fingerprint / Windows Hello / passkeys
// in browsers) via @simplewebauthn/server — an established, widely-audited library.
// This is NOT faked: it performs actual challenge/response cryptographic verification.
//
// TODO(you): run `npm install @simplewebauthn/server @simplewebauthn/browser` in backend/
// and frontend/ respectively (added to package.json dependencies — not auto-installed
// in this environment since it has no network access to npm).
//
// IMPORTANT — WebAuthn's browser API (navigator.credentials.create/get) only works on:
//   - localhost (fine for local dev, works out of the box), or
//   - a real HTTPS origin in production.
// It will NOT work over plain HTTP on a non-localhost domain — this is a browser
// security requirement, not a bug in this code.
//
// TODO(you): set these for production (defaults below are correct for local dev only):
//   RP_NAME=Chatnova
//   RP_ID=localhost              # must exactly match your production domain, no scheme/port
//   RP_ORIGIN=http://localhost:5173

import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { db } from "../../db.js";

const RP_NAME = process.env.RP_NAME || "Chatnova";
const RP_ID = process.env.RP_ID || "localhost";
const RP_ORIGIN = process.env.RP_ORIGIN || "http://localhost:5173";

// Registration/auth challenges are short-lived and single-use — stored in memory
// keyed by userId, not persisted (they're meaningless after the flow completes).
const pendingChallenges = new Map();

export async function startRegistration(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: RP_ID,
    userID: Buffer.from(userId),
    userName: user.name,
    attestationType: "none",
    excludeCredentials: (user.webauthnCredentials || []).map((c) => ({ id: c.id, type: "public-key" })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
  });

  pendingChallenges.set(userId, options.challenge);
  return options;
}

export async function finishRegistration(userId, response, deviceName) {
  const expectedChallenge = pendingChallenges.get(userId);
  if (!expectedChallenge) throw new Error("No pending registration — start again");

  const verification = await verifyRegistrationResponse({
    response, expectedChallenge, expectedOrigin: RP_ORIGIN, expectedRPID: RP_ID,
  });
  pendingChallenges.delete(userId);

  if (!verification.verified || !verification.registrationInfo) throw new Error("Registration verification failed");

  const { credentialID, credentialPublicKey, counter } = verification.registrationInfo;
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  user.webauthnCredentials ||= [];
  user.webauthnCredentials.push({
    id: Buffer.isBuffer(credentialID) ? credentialID.toString("base64url") : credentialID,
    publicKey: Buffer.from(credentialPublicKey).toString("base64url"),
    counter, deviceName: deviceName || "Passkey", createdAt: Date.now(),
  });
  await db.write();

  return { ok: true, credentialCount: user.webauthnCredentials.length };
}

export async function startAuthentication(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user?.webauthnCredentials?.length) throw new Error("No passkey registered for this account");

  const options = await generateAuthenticationOptions({
    rpID: RP_ID,
    allowCredentials: user.webauthnCredentials.map((c) => ({ id: c.id, type: "public-key" })),
    userVerification: "preferred",
  });

  pendingChallenges.set(userId, options.challenge);
  return options;
}

export async function finishAuthentication(userId, response) {
  const expectedChallenge = pendingChallenges.get(userId);
  if (!expectedChallenge) throw new Error("No pending authentication — start again");

  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  const credential = user?.webauthnCredentials?.find((c) => c.id === response.id);
  if (!credential) throw new Error("Unknown credential");

  const verification = await verifyAuthenticationResponse({
    response, expectedChallenge, expectedOrigin: RP_ORIGIN, expectedRPID: RP_ID,
    authenticator: {
      credentialID: credential.id,
      credentialPublicKey: Buffer.from(credential.publicKey, "base64url"),
      counter: credential.counter,
    },
  });
  pendingChallenges.delete(userId);

  if (!verification.verified) throw new Error("Authentication verification failed");

  credential.counter = verification.authenticationInfo.newCounter;
  await db.write();
  return { ok: true };
}

export async function listCredentials(userId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  return (user?.webauthnCredentials || []).map(({ id, deviceName, createdAt }) => ({ id, deviceName, createdAt }));
}

export async function removeCredential(userId, credentialId) {
  await db.read();
  const user = db.data.users.find((u) => u.id === userId);
  if (!user) throw new Error("User not found");
  user.webauthnCredentials = (user.webauthnCredentials || []).filter((c) => c.id !== credentialId);
  await db.write();
  return { ok: true };
}
