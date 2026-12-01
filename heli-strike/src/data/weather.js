// Weather presets. Wind direction is the direction the wind blows FROM (deg).
export const WEATHER = {
  clear: { id: 'clear', label: 'Klar', temp: 14, windDir: 270, windSpeed: 3, gust: 1, turbulence: 0.12, visibility: 9000, cloud: 0.15, rain: 0 },
  gusty: { id: 'gusty', label: 'Böig, bewölkt', temp: 7, windDir: 250, windSpeed: 9, gust: 5, turbulence: 0.45, visibility: 5500, cloud: 0.65, rain: 0 },
  storm: { id: 'storm', label: 'Sturm, Regen', temp: 3, windDir: 235, windSpeed: 15, gust: 8, turbulence: 0.9, visibility: 2600, cloud: 0.95, rain: 1 },
  hot:   { id: 'hot', label: 'Heiß & hoch', temp: 36, windDir: 200, windSpeed: 4, gust: 2, turbulence: 0.25, visibility: 7000, cloud: 0.05, rain: 0 },
};
