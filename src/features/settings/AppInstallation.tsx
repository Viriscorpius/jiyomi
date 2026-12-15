import { useEffect, useReducer } from "react";
import { applyUpdate, getPwaState, installApp, subscribePwa } from "../../pwa";

export function AppInstallation() {
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  useEffect(() => subscribePwa(refresh), []);
  const state = getPwaState();
  return (
    <section className="app-installation" aria-labelledby="installation-title">
      <h2 id="installation-title">Use Jiyomi anywhere</h2>
      <details>
        <summary>Previously Yomi Reader</summary>
        <p>Jiyomi is the new name for Yomi Reader. Your existing installation and saved data continue to work here.</p>
        <p>New address: <a href="https://viriscorpius.github.io/jiyomi/" target="_blank" rel="noreferrer">Open Jiyomi</a>. The <a href="https://viriscorpius.github.io/yomi-reader/" target="_blank" rel="noreferrer">original address</a> remains supported.</p>
        <p>You can keep your current installation. Before adding a new Home Screen installation or switching devices, download a backup below. If the new installation has a separate library, restore that backup there and verify your readings and progress before removing the old installation.</p>
      </details>
      <p role="status">
        {state.status === "ready" ? "Ready for offline reading on this device." :
          state.status === "preparing" ? "Preparing offline reading. Keep the app open until it is ready." :
            "Offline setup is unavailable here. Open the published app using HTTPS, or try again with an internet connection."}
      </p>
      {state.installed ? <p>Jiyomi is running as an installed app.</p> : state.canInstall ? (
        <button className="primary-action" onClick={() => void installApp()}>Install Jiyomi</button>
      ) : (
        <p>On iPhone or iPad, open in Safari and choose Share → Add to Home Screen. On Android, use Chrome’s Install app or Add to Home screen menu. On PC, use the install option in Chrome or Edge.</p>
      )}
      {state.updateAvailable && (
        <div>
          <p>An update is ready. Finish any edits before reloading.</p>
          <button className="primary-action" onClick={applyUpdate}>Reload to update</button>
        </div>
      )}
      <p className="small-print">Your library and progress are saved on this device. They do not automatically sync across devices. Clearing this site’s storage removes its saved readings.</p>
    </section>
  );
}
