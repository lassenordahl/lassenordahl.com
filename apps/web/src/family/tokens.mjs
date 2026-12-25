// The design tokens live in theme.css. Things drawn without CSS (the map's canvas, WebGL) read them here.
export const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
// The shade for a side of the family, 0 to 4.
export const shade = (side) => token(`side-${side}`);
