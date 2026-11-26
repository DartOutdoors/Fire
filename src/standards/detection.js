// Point detector spacing rules – based on AS 1670.1 (Fire detection, warning, control and
// intercom systems – System design, installation and commissioning – Fire) for flat ceilings.
// Confirm against the current edition; sloping / beamed / high ceilings need specific treatment.
//
//  maxSpacing   max distance between detectors, m
//  maxWall      max distance from a wall to the nearest detector, m
//  maxRadius    no point on the ceiling further than this (horizontally) from a detector, m
//  minWall      detectors not closer than this to a wall / ceiling junction, m
//  maxHeight    ceiling height above which this detector type should be reviewed, m

export const DETECTORS = {
  smoke: { label: 'Smoke detector (point, photoelectric)', short: 'S', maxSpacing: 10.0, maxWall: 5.0, maxRadius: 7.2, minWall: 0.3, maxHeight: 15 },
  heat:  { label: 'Heat detector (point)',                  short: 'H', maxSpacing: 7.0,  maxWall: 3.5, maxRadius: 5.0, minWall: 0.3, maxHeight: 9 },
};
