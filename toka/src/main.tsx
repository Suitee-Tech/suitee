
 import { createRoot } from "react-dom/client";
 import App from "./app/App.tsx";
 import "./styles/index.css";

 // Recover from stale-chunk errors after a deploy.
 //
 // When a new build ships, the old index.html cached in the browser still
 // references chunk filenames whose hashes no longer exist on the server.
 // Dynamic imports (e.g. the SuperDoc editor lazy-loading remark-gfm) then
 // throw "Failed to fetch dynamically imported module". The user sees a
 // broken feature with no recourse short of a manual hard refresh.
 //
 // Vite emits the `vite:preloadError` event for exactly this case. Reload
 // once — `sessionStorage` flag prevents an infinite loop if the error is
 // not actually transient (e.g. the chunk really is missing from the
 // deploy).
 const RELOAD_KEY = "viteChunkReloadAttempted";
 window.addEventListener("vite:preloadError", (event) => {
   if (sessionStorage.getItem(RELOAD_KEY) === "1") {
     console.error("[vite:preloadError] reload already attempted; giving up", event);
     return;
   }
   sessionStorage.setItem(RELOAD_KEY, "1");
   console.warn("[vite:preloadError] stale chunk detected — reloading to pick up the new build", event);
   window.location.reload();
 });
 // Clear the flag on a fully-loaded page so the next genuine deploy can
 // trigger the reload again.
 window.addEventListener("load", () => sessionStorage.removeItem(RELOAD_KEY));

 createRoot(document.getElementById("root")!).render(<App />);
