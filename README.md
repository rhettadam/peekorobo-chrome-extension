# Peekorobo Chrome extension

A compact popup UI that calls the same [Peekorobo](https://www.peekorobo.com) HTTP API 

## Requirements

- **Google Chrome** (or another Chromium browser that supports Manifest V3 extensions).
- A valid **Peekorobo API key** (`X-API-Key`, same as your account / Swagger).

## Usage

- **Team** — Profile and season stats. **Awards** and **Event history** open paginated tables (`/team/.../awards`, `/team/.../events`). Optional year filters the perf rows and those tables.
- **Event** — After metadata loads, use **Rankings** (paginated W–L–T), **Metrics** (paginated ACE/RAW table), **Awards**, or **Matches** (newest first, paginated).
- **API** — **Ping API** calls `GET /authorize` 
