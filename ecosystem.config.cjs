// PM2 Ecosystem Configuration
// Keep ports out of browsers' blocked-port list (e.g. 6000 is X11 and refused by
// Chrome/Firefox). `ports.ui` tells PortOS this process serves a browser UI.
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
