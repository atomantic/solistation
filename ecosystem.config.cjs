// PM2 Ecosystem Configuration
// Serves the game on port 5573. Keep ports out of browsers' blocked-port list
// (e.g. 6000 is X11 and refused by Chrome/Firefox). `ports.ui` marks this
// process as serving a browser UI for process managers that read it.
const PORTS = { UI: 5573 };

module.exports = {
  apps: [
    {
      name: 'solistation',
      cwd: __dirname,
      script: 'serve.js',
      watch: false,
      ports: { ui: 5573 },
      env: {
        NODE_ENV: 'development',
        PORT: PORTS.UI
      }
    }
  ]
};
