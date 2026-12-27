# Self-hosted TURN server (Coturn) — free alternative to a paid TURN provider

Calls in this app work over STUN-only (free, public, zero config) on most networks.
TURN is only needed when both callers are behind strict/symmetric NAT (common on
corporate Wi-Fi or some mobile carriers) where a direct P2P connection can't be made.

You do **not** need to pay for a TURN provider — you can self-host Coturn for free
on any small VPS (a $5/mo box is plenty for a handful of concurrent calls).

## 1. docker-compose.yml

```yaml
version: "3.8"
services:
  coturn:
    image: coturn/coturn:latest
    network_mode: host   # coturn needs a wide UDP port range; host networking is simplest
    restart: unless-stopped
    volumes:
      - ./turnserver.conf:/etc/coturn/turnserver.conf:ro
```

## 2. turnserver.conf

```
listening-port=3478
tls-listening-port=5349
fingerprint
lt-cred-mech
user=YOUR_TURN_USERNAME:YOUR_TURN_PASSWORD
realm=your-domain.com
total-quota=100
stale-nonce=600
no-multicast-peers
min-port=49152
max-port=65535
```

Replace `YOUR_TURN_USERNAME` / `YOUR_TURN_PASSWORD` / `your-domain.com`, then:

```bash
docker compose up -d
```

## 3. Point the backend at it

In `backend/.env`:
```
TURN_URL=turn:your-server-ip:3478
TURN_USERNAME=YOUR_TURN_USERNAME
TURN_CREDENTIAL=YOUR_TURN_PASSWORD
```

Restart the backend — `config/webrtc.js` picks this up automatically and includes it
in the ICE server list sent to the frontend. No code changes needed.

## Alternative: managed TURN (paid, less setup)
If you'd rather not run your own server, Twilio's Network Traversal Service or Xirsys
both offer TURN credentials via API — same `.env` variables apply once you have them.
