# Digital Twin Parkir Motor (2D Public Dashboard + NestJS)

Struktur proyek terpisah antara **Backend (NestJS + TypeScript)** dan **Frontend Publik 2D (HTML/CSS/Canvas)**.

## Menjalankan Backend (NestJS)
```bash
cd backend
npm install
npm run start:dev
```
- WebSocket Gateway: `ws://localhost:8765/ws`
- REST API Snapshot: `GET http://localhost:3000/api/parking/snapshot`
- REST API Telemetry: `POST http://localhost:3000/api/parking/telemetry`

## Menjalankan Frontend Publik
```bash
cd frontend
npx serve . -l 8080
```
Atau menggunakan Python:
```bash
cd frontend
py -m http.server 8080
```
Buka `http://localhost:8080` di browser.
