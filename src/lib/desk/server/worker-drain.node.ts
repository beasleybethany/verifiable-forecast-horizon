// Installed srvx defaults to a five-second graceful shutdown window.
// Render allows up to 30 seconds by default; leave five seconds of headroom.
// Honor an explicit host setting. Only registered for the Node build.
export default function configureWorkerDrain() {
  process.env["SERVER_SHUTDOWN_TIMEOUT"] ??= "25";
}
