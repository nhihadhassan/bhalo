// A home-screen app keeps its own storage, so a link opened from it would put
// the progress in the browser instead of in the new app.
export const isHomeScreenApp = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;
