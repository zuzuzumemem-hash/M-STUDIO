/* ==========================================================================
   M Studio — configuration
   --------------------------------------------------------------------------
   Everything works out of the box in DEMO MODE (localStorage + in-browser
   adapters). Add real credentials below to switch auth to Supabase and
   devices / billing / checkout to your Cloudflare Worker.

   1. Supabase Auth
      url      → https://<project-ref>.supabase.co
      anonKey  → Project Settings → API → anon public key
      Then run supabase/schema.sql and add the redirect URL
      (https://your-site.example/) under Authentication → URL Configuration.

   2. Cloudflare Worker API (see worker/README notes in README.md)
      apiBaseUrl → https://mstudio-api.<your-subdomain>.workers.dev
      Leave empty to keep using the built-in demo adapters.

   3. Installer downloads (Cloudflare R2 public routes or Worker /api/download)
      downloads.mac / downloads.windows → full https URLs. When empty the
      download dialog runs a clearly-labelled sandbox simulation.
   ========================================================================== */
window.MSTUDIO_CONFIG = {
  supabase: {
    url: '',       // e.g. 'https://abcdefghijklm.supabase.co'
    anonKey: ''    // e.g. 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
  },
  apiBaseUrl: '',  // e.g. 'https://mstudio-api.example.workers.dev'
  downloads: {
    mac: '',       // e.g. 'https://downloads.mstudio.app/MStudio-1.8.0-macOS-universal.pkg'
    windows: ''    // e.g. 'https://downloads.mstudio.app/MStudio-1.8.0-Windows-x64.exe'
  },
  supportEmail: 'support@mstudio.app',
  version: '1.8.0'
};
