// Point detector rules – AS 1670.1:2018 (Fire detection, warning, control and intercom systems –
// System design, installation and commissioning – Fire). Level (flat) ceilings.
//
//  maxRadius    no point on the ceiling further than this from the nearest detector, m
//               (heat Cl 4.1.2 = 5 m; smoke Cl 5.1.2 = 7 m)
//  maxSpacing   distance from any detector to its nearest detector, m (heat 7 m; smoke 10 m)
//  maxWall      nearest row of detectors to any wall / partition, m (heat Cl 4.1.4 = 3.5 m; smoke Cl 5.1.4 = 5 m)
//  minWall      not closer to a wall / partition than, m (Cl 4.1.4, 5.1.4 = 0.3 m)
//  airSupply    not closer to an air-supply opening than, m (heat 0.4 m; smoke 0.9 m) – not modelled, check on site
//  maxHeight    point smoke detectors not above 12 m (Cl 5.1.1); heat detectors not generally suitable above 9 m (App. M.3.1)
//
// Note: with a 7 m smoke radius a full 10 m × 10 m square grid does not comply (its corners are 7.07 m
// from the detectors) – the layout engine applies the radius rule, giving ≤ 9.9 m on a square grid.

export const STANDARD = 'AS 1670.1:2018';

export const DETECTORS = {
  smoke: { label: 'Smoke detector (point, photoelectric)', short: 'S', maxSpacing: 10.0, maxWall: 5.0, maxRadius: 7.0, minWall: 0.3, airSupply: 0.9, maxHeight: 12 },
  heat:  { label: 'Heat detector (point)',                  short: 'H', maxSpacing: 7.0,  maxWall: 3.5, maxRadius: 5.0, minWall: 0.3, airSupply: 0.4, maxHeight: 9 },
};

/** Cl 3.28(f) – sanitary spaces (WC, shower, bathroom) under this floor area opening off a protected area need no detector. */
export const SANITARY_EXEMPT_AREA = 3.5;
