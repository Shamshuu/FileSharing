const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const path = require("path");
const multer = require('multer');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const clients = new Map();

// Session management
// sessions: {
//   [code]: {
//     sender: ws,
//     receiver: ws
//   }
// }
const sessions = {};

app.use(express.static(path.join(__dirname, "../frontEnd")));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontEnd/main.html"));
});

server.listen(3000, () => {
  console.log("Signaling server running at http://localhost:3000");
});

wss.on('connection', (ws) => {
  ws.on('message', (message) => {
    let data;
    try {
      data = JSON.parse(message);
    } catch (e) {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON' }));
      return;
    }

    // Handle signaling messages
    switch (data.type) {
      case 'create-session': {
        // Sender creates a session
        const { code } = data;
        if (sessions[code]) {
          ws.send(JSON.stringify({ type: 'error', message: 'Code already in use' }));
          return;
        }
        sessions[code] = {
          sender: ws,
          receiver: null,
        };
        ws.sessionCode = code;
        ws.isSender = true;
        ws.send(JSON.stringify({ type: 'session-created', code }));
        break;
      }
      case 'join-session': {
        // Receiver joins a session
        const { code } = data;
        const session = sessions[code];
        if (!session) {
          ws.send(JSON.stringify({ type: 'error', message: 'Session not found' }));
          return;
        }
        if (session.receiver) {
          ws.send(JSON.stringify({ type: 'error', message: 'Session full' }));
          return;
        }
        session.receiver = ws;
        ws.sessionCode = code;
        ws.isSender = false;
        ws.send(JSON.stringify({ type: 'session-joined', code }));
        // Notify sender a receiver joined
        session.sender.send(JSON.stringify({ type: 'receiver-joined' }));
        break;
      }
      case 'signal': {
        // Relay signaling data
        const { code, signal } = data; // Remove 'to' from destructure
        const session = sessions[code];
        if (!session) return;
        if (ws.isSender) {
          // Sender relays to receiver
          if (session.receiver) {
            session.receiver.send(JSON.stringify({ type: 'signal', from: 'sender', signal }));
          }
        } else {
          // Receiver relays to sender
          session.sender.send(JSON.stringify({ type: 'signal', from: 'receiver', signal }));
        }
        break;
      }
      default:
        ws.send(JSON.stringify({ type: 'error', message: 'Unknown message type' }));
    }
  });

  ws.on('close', () => {
    // Clean up sessions
    const code = ws.sessionCode;
    if (!code) return;
    const session = sessions[code];
    if (!session) return;
    if (ws.isSender) {
      // End session for receiver
      if (session.receiver) {
        session.receiver.send(JSON.stringify({ type: 'session-ended' }));
        session.receiver.close();
      }
      delete sessions[code];
    } else {
      session.receiver = null;
      // Optionally notify sender
      session.sender.send(JSON.stringify({ type: 'receiver-left' }));
    }
  });
});

const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    // Use code as filename prefix
    cb(null, req.body.code + '_' + Date.now() + '_' + file.originalname);
  }
});
const upload = multer({ storage });

// In-memory map: code -> { path, originalname, mimetype }
const fileMap = {};

app.post('/api/upload', upload.single('file'), (req, res) => {
  const code = req.body.code;
  if (!code || !req.file) return res.status(400).send('Missing code or file');
  // Only allow one file per code
  if (fileMap[code]) return res.status(409).send('File already uploaded for this code');
  fileMap[code] = {
    path: req.file.path,
    originalname: req.file.originalname,
    mimetype: req.file.mimetype
  };
  res.status(200).send('File uploaded');
});

app.get('/api/download', (req, res) => {
  const code = req.query.code;
  const entry = fileMap[code];
  if (!entry) return res.status(404).send('File not found');
  res.setHeader('Content-Disposition', `attachment; filename="${entry.originalname}"`);
  res.setHeader('Content-Type', entry.mimetype);
  const filestream = fs.createReadStream(entry.path);
  filestream.pipe(res);
  // Optionally, delete file after download
  filestream.on('close', () => {
    fs.unlink(entry.path, () => {});
    delete fileMap[code];
  });
});
