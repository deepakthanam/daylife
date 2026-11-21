/**
 * Manifest V3 template. Permissions are deliberately minimal:
 * - no host_permissions and no static content_scripts: page access only via
 *   `activeTab` + on-demand `chrome.scripting.executeScript` after a user gesture.
 * - `identity` for Google sign-in / incremental OAuth (tokens are cached by Chrome, not by us).
 */
export function buildManifest(env: Record<string, string>, mode: string): Record<string, unknown> {
  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: mode === 'production' ? 'Day In Life — The AI Life Companion' : 'Day In Life (dev)',
    short_name: 'Day In Life',
    version: '0.1.0',
    description: 'Your life. Organised. Intelligent. Protected. Private, offline-capable AI companion.',
    minimum_chrome_version: '139',
    icons: { '16': 'icons/icon16.png', '32': 'icons/icon32.png', '48': 'icons/icon48.png', '128': 'icons/icon128.png' },
    action: { default_title: 'Open Day In Life', default_icon: { '16': 'icons/icon16.png', '32': 'icons/icon32.png' } },
    side_panel: { default_path: 'sidepanel.html' },
    background: { service_worker: 'background.js', type: 'module' },
    permissions: ['sidePanel', 'storage', 'contextMenus', 'alarms', 'notifications', 'activeTab', 'scripting', 'identity'],
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+Shift+D' }, description: 'Open Day In Life' },
    },
    content_security_policy: {
      extension_pages:
        "script-src 'self'; object-src 'self'; base-uri 'none'; form-action 'none'; " +
        "connect-src 'self' https://*.googleapis.com https://*.cloudfunctions.net https://*.run.app https://*.firebaseio.com wss://*.firebaseio.com",
    },
  };
  if (env.VITE_GOOGLE_OAUTH_CLIENT_ID) {
    manifest.oauth2 = {
      client_id: env.VITE_GOOGLE_OAUTH_CLIENT_ID,
      // Identity only. Gmail/Calendar/Tasks scopes are requested incrementally at feature enable time.
      scopes: ['openid', 'email', 'profile'],
    };
  }
  if (env.VITE_EXTENSION_PUBLIC_KEY) manifest.key = env.VITE_EXTENSION_PUBLIC_KEY;
  return manifest;
}
