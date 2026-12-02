// Room / occupancy presets. Choosing a room type fills in defaults which can be overridden per room.
//
//  hazard           AS 2118.1:2017 hazard class – from the occupancy lists in Appendix A
//  reducedCoverage  LH reduced coverage applies – AS 2118.1 Cl 9.4.3 (12 m², 4.2 m, 2.1 m)
//  process          HHP process occupancy key (AS 2118.1 Table 11.3.4.3)
//  detector         'smoke' | 'heat' | 'none' – AS 1670.1:2018 Appendix M guidance
//  sanitary         WC / shower / bathroom – no detector needed under 3.5 m² (AS 1670.1 Cl 3.28(f))
//  ambient          typical ambient noise, dB(A) (estimate – measure where it matters)
//  sleeping         sleeping area
//  spk              emergency warning speakers normally placed in the room
//  acoustic         room finishes for the speaker sound model: 'soft' | 'medium' (default) | 'hard'
//  ref              where the classification comes from

export const ROOM_TYPES = {
  office:      { acoustic: 'soft', label: 'Office / open plan',                     hazard: 'LH',  detector: 'smoke', ambient: 50, sleeping: false, spk: true,  ref: 'AS 2118.1 A2(k)' },
  meeting:     { acoustic: 'soft', label: 'Meeting / boardroom',                    hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: false, spk: true,  ref: 'AS 2118.1 A2(k)' },
  corridor:    { label: 'Corridor / passage',                     hazard: 'LH',  detector: 'smoke', ambient: 50, sleeping: false, spk: true,  ref: 'Same as the occupancy it serves' },
  lobby:       { label: 'Lobby / foyer / reception',              hazard: 'LH',  detector: 'smoke', ambient: 55, sleeping: false, spk: true,  ref: 'Same as the occupancy it serves' },
  living:      { label: 'Residential living / dining',            hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: false, spk: true,  ref: 'AS 2118.1 A2(m)' },
  bedroom:     { acoustic: 'soft', label: 'Bedroom (sleeping area)',                hazard: 'LH',  detector: 'smoke', ambient: 35, sleeping: true,  spk: true,  ref: 'AS 2118.1 A2(m)' },
  hotelroom:   { acoustic: 'soft', label: 'Hotel / motel / boarding room',          hazard: 'LH',  detector: 'smoke', ambient: 40, sleeping: true,  spk: true,  ref: 'AS 2118.1 A2(c),(m)' },
  ward:        { acoustic: 'soft', label: 'Hospital / residential care',            hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: true,  spk: true,  ref: 'AS 2118.1 A2(g)' },
  consulting:  { acoustic: 'soft', label: 'Medical / dental consulting room',       hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: false, spk: true,  ref: 'AS 2118.1 A2(i)' },
  classroom:   { acoustic: 'soft', label: 'Classroom / lecture room',               hazard: 'LH',  detector: 'smoke', ambient: 55, sleeping: false, spk: true,  ref: 'AS 2118.1 A2(n)' },
  gym:         { acoustic: 'hard', label: 'Gymnasium',                              hazard: 'LH',  detector: 'smoke', ambient: 65, sleeping: false, spk: true,  ref: 'AS 2118.1 A2(f)' },
  bathroom:    { acoustic: 'hard', label: 'Bathroom / WC / shower / ensuite',       hazard: 'LH',  detector: 'heat',  ambient: 45, sleeping: false, spk: false, sanitary: true, ref: 'AS 1670.1 Cl 3.28(f), App. M (i)' },
  stair:       { acoustic: 'hard', label: 'Enclosed stairway',                      hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: false, spk: true,  ref: 'AS 1670.1 Cl 3.27.9 (smoke at each level)' },
  kitchenette: { acoustic: 'hard', label: 'Kitchen / kitchenette (in LH building)', hazard: 'LH',  reducedCoverage: true, detector: 'heat', ambient: 50, sleeping: false, spk: false, ref: 'AS 2118.1 Cl 9.4.3; AS 1670.1 App. M (ii)' },
  laundry:     { acoustic: 'hard', label: 'Laundry (domestic-type equipment)',      hazard: 'LH',  reducedCoverage: true, detector: 'heat', ambient: 55, sleeping: false, spk: true, ref: 'AS 2118.1 Cl 9.4.3; AS 1670.1 App. M (i)' },
  storeroom:   { label: 'Store room (in LH building)',            hazard: 'LH',  reducedCoverage: true, detector: 'smoke', ambient: 45, sleeping: false, spk: true, ref: 'AS 2118.1 Cl 9.4.3' },
  comms:       { label: 'Comms / server room (< 126 m²)',         hazard: 'LH',  reducedCoverage: true, detector: 'smoke', ambient: 60, sleeping: false, spk: true, ref: 'AS 2118.1 A2(e), Cl 9.4.3' },
  plant:       { acoustic: 'hard', label: 'Plant room (building services)',         hazard: 'OH1', detector: 'heat',  ambient: 80, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.1(l)' },
  restaurant:  { label: 'Restaurant / café',                      hazard: 'OH1', detector: 'smoke', ambient: 65, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.1(o)' },
  kitchen:     { acoustic: 'hard', label: 'Commercial kitchen (restaurant / café)', hazard: 'OH1', detector: 'heat',  ambient: 70, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.1(o); AS 1670.1 App. M (ii)' },
  clubhotel:   { label: 'Club / hotel public areas (not gaming / entertainment)', hazard: 'OH1', detector: 'smoke', ambient: 65, sleeping: false, spk: true, ref: 'AS 2118.1 A3.1(d)' },
  carpark:     { acoustic: 'hard', label: 'Car park',                               hazard: 'OH2', detector: 'heat',  ambient: 70, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.2(k); AS 1670.1 App. M (xi)' },
  laundrycomm: { acoustic: 'hard', label: 'Commercial laundry / dry cleaner',       hazard: 'OH2', detector: 'heat',  ambient: 70, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.2(j)' },
  workshop:    { acoustic: 'hard', label: 'Engineering / metal workshop',           hazard: 'OH2', detector: 'heat',  ambient: 75, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.2(h)' },
  vehicleshop: { acoustic: 'hard', label: 'Vehicle workshop',                       hazard: 'OH2', detector: 'heat',  ambient: 75, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.2(r)' },
  retail:      { label: 'Retail shop / showroom',                 hazard: 'OH3', detector: 'smoke', ambient: 60, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.3(q),(pp)' },
  dept:        { label: 'Department store / shopping mall',       hazard: 'OH3', detector: 'smoke', ambient: 65, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.3(q)' },
  theatre:     { acoustic: 'soft', label: 'Theatre / cinema / indoor sports hall',  hazard: 'OH3', detector: 'smoke', ambient: 60, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.3(vv)' },
  datacentre:  { label: 'IT data centre',                         hazard: 'OH3', detector: 'smoke', ambient: 70, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.3(aa)' },
  woodwork:    { acoustic: 'hard', label: 'Woodworking shop',                       hazard: 'OH3', detector: 'heat',  ambient: 80, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.3(ccc)' },
  warehouse:   { acoustic: 'hard', label: 'Warehouse / storage building',           hazard: 'OH3', detector: 'smoke', ambient: 65, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.3(aaa) – check storage height against App. A4.2' },
  studio:      { label: 'Film / TV studio',                       hazard: 'OHS', detector: 'smoke', ambient: 50, sleeping: false, spk: true,  ref: 'AS 2118.1 A3.4(e)' },
  process:     { acoustic: 'hard', label: 'High hazard process area',               hazard: 'HHP', process: 'plastics', detector: 'heat', ambient: 85, sleeping: false, spk: true, ref: 'AS 2118.1 A4.1, Table 11.3.4.3' },
  hhstorage:   { acoustic: 'hard', label: 'High hazard storage (racked / high-piled)', hazard: 'HHS', detector: 'smoke', ambient: 65, sleeping: false, spk: true, ref: 'AS 2118.1 A4.2, Cl 11.5–11.6' },
};

export const DEFAULT_ROOM_TYPE = 'office';

/** Room fields that a room type sets. */
export function typeDefaults(type) {
  const t = ROOM_TYPES[type];
  if (!t) return {};
  return {
    type, hazard: t.hazard, detector: t.detector, ambient: t.ambient, sleeping: t.sleeping, ewis: t.spk,
    reducedCoverage: !!t.reducedCoverage, sanitary: !!t.sanitary, process: t.process || null, acoustic: t.acoustic || 'medium',
  };
}

/** Old room-type keys from v0.1/v0.2 project files → current keys. */
export const LEGACY_TYPES = { store: 'storeroom', process: 'process', warehouse: 'hhstorage' };
