# Rebuilt MMTC / AKF app

Recovered from a Claude Code session after the original folder was deleted.
Files marked `// RECONSTRUCTED` were rewritten from how the surviving code uses them; they are not the originals.

Run (two terminals):
    cd be && npm install && npm start          # API on :8000
    cd fe-react && npm install && npm run dev   # UI on :5173

API shapes: CONTRACT.md. Data lives in be/data/store (JSON files). be/.env holds locally generated VAPID keys;
set SMTP_HOST/SMTP_USER/SMTP_PASSWORD there to enable email alerts.
