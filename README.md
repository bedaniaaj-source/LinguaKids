# LinguaKids

LinguaKids teaches English and Filipino through classroom and home missions, reading materials, translation, and photo vocabulary for Grades 1–6.

## Build and deployment

- The root Dockerfile builds the web app and starts the public Python API with a local inference service. Railway can use the Dockerfile with `/ready` as its health check.
- The browser camera models, voice clips, and storybook illustrations are included in this repository and checked during the build. The Docker build retrieves pinned translation weights and the optional noncommercial school voice weights.
- Set runtime variables in the hosting provider. Use the existing Supabase project to retain accounts, school records, and home progress. Configure the new public address in Supabase Auth and keep the server key, inference secret, and optional Cloudflare vision token in the backend environment.
- Mount persistent storage at `/data` when restoring model releases or other persistent server files. Keep database exports, training datasets, and APK signing files in private storage.
- The Android wrapper is in `apps/linguakids_android`. The signed download is published from `apps/linguakids_web/public/downloads/`. For a hosting change, update the launch URL and Digital Asset Links, then rebuild with the existing release key.

Run the web build and unit tests from `apps/linguakids_web` with Node.js 22.

```sh
npm ci
npm test
npm run build
```
