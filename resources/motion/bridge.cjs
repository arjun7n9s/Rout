// What an agent starts as its "motion" tool server: a pipe between its standard input and output and the running Rout.
// Rout answers; this only carries the lines. Run by Rout's own program as plain Node, so nothing needs installing.
const net = require('node:net');

const socket = net.connect(process.env.ROUT_MOTION_PIPE || '');
socket.write(`${process.env.ROUT_MOTION_KEY || ''}\n`);
process.stdin.pipe(socket);
socket.pipe(process.stdout);
socket.on('close', () => process.exit(0));
socket.on('error', (error) => {
  process.stderr.write(`Rout isn't there: ${error.message}\n`);
  process.exit(1);
});
process.stdin.on('end', () => socket.end());
