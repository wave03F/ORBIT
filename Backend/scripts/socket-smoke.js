/**
 * Final Compose validation helper: proves one authorized Socket.IO connection
 * against the running container, and that an unauthenticated handshake is
 * rejected. Run with `node scripts/socket-smoke.js <baseUrl> <accessToken>`.
 */
const { io } = require('socket.io-client');

const baseUrl = process.argv[2];
const accessToken = process.argv[3];

function connect(auth) {
  return new Promise((resolve) => {
    const socket = io(`${baseUrl}/tracking`, {
      auth,
      transports: ['websocket'],
      reconnection: false,
      timeout: 8000,
    });
    socket.on('connect', () => {
      socket.disconnect();
      resolve({ ok: true });
    });
    socket.on('connect_error', (error) => {
      socket.close();
      resolve({ ok: false, code: error.data ? error.data.code : error.message });
    });
  });
}

async function main() {
  const authorized = await connect({ accessToken });
  console.log(`AUTHORIZED_SOCKET=${authorized.ok ? 'connected' : `rejected:${authorized.code}`}`);

  const anonymous = await connect({});
  console.log(
    `ANONYMOUS_SOCKET=${anonymous.ok ? 'connected (unexpected)' : `rejected:${anonymous.code}`}`,
  );

  process.exit(authorized.ok && !anonymous.ok ? 0 : 1);
}

void main();
