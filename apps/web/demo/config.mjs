// Demo-recorder configuration. Everything is overridable by environment variables so the same
// scripts run unchanged on any machine or CI. Nothing here is a secret: the password is read from
// the environment only for the one-time sign-in that produces the saved session (auth.json), and it
// is never written to a take or printed.
import { resolve } from 'node:path';

const bool = (v, d) => (v == null || v === '' ? d : /^(1|true|yes|on)$/i.test(v));
const num = (v, d) => (v == null || v === '' ? d : Number(v));

const OUT_DIR = resolve(process.env.TASKFLOW_DEMO_OUT ?? 'demo/out');

export const cfg = {
  // Where the app is. A real domain gets a valid cert; the appliance's EC2 hostname is self-signed
  // (ignoreHTTPSErrors below covers that). Default assumes `pnpm --filter web dev`.
  baseURL: process.env.TASKFLOW_DEMO_URL ?? 'http://localhost:5174',

  // Credentials for the ONE-TIME sign-in that saves the session. After auth.json exists you don't
  // need these at all — delete them from the environment and the saved session is reused.
  email: process.env.TASKFLOW_DEMO_EMAIL ?? '',
  password: process.env.TASKFLOW_DEMO_PASSWORD ?? '',

  outDir: OUT_DIR,
  takesDir: resolve(OUT_DIR, 'takes'),
  framesDir: resolve(OUT_DIR, 'frames'),
  authFile: resolve(process.env.TASKFLOW_DEMO_AUTH ?? resolve(OUT_DIR, 'auth.json')),
  finalVideo: resolve(OUT_DIR, process.env.TASKFLOW_DEMO_FILE ?? 'demo.mp4'),

  viewport: {
    width: num(process.env.TASKFLOW_DEMO_WIDTH, 1280),
    height: num(process.env.TASKFLOW_DEMO_HEIGHT, 720),
  },
  deviceScaleFactor: num(process.env.TASKFLOW_DEMO_DSF, 1),
  headless: bool(process.env.TASKFLOW_DEMO_HEADLESS, true),
  slowMo: num(process.env.TASKFLOW_DEMO_SLOWMO, 0),
  // Needed for the appliance's self-signed certificate; harmless against a real domain.
  ignoreHTTPSErrors: bool(process.env.TASKFLOW_DEMO_IGNORE_TLS, true),

  ffmpeg: process.env.TASKFLOW_DEMO_FFMPEG ?? 'ffmpeg',

  // Sign-in selectors — match this app today (apps/web/src/modules/auth/pages/sign-in.page.tsx).
  // Override here if the auth UI changes.
  login: {
    path: '/sign-in',
    email: 'Email',
    password: 'Password',
    submit: 'Sign in',
    // Signed in once the URL leaves /sign-in (the app redirects to /, /onboarding or /admin/*).
    stillSignedOut: /\/sign-in\b/,
  },
};
