// Room / occupancy presets. Choosing a room type fills in sensible defaults which can be
// overridden per room. Hazard classifications follow the typical examples in AS 2118.1 –
// always confirm the classification for the actual use and fire load.
//
//  hazard     AS 2118.1 hazard class key
//  detector   'smoke' | 'heat' | 'none'
//  ambient    typical ambient noise, dB(A)
//  sleeping   sleeping area (EWIS 75 dB(A) at bed head)
//  spk        whether EWIS speakers are normally placed in the room

export const ROOM_TYPES = {
  office:     { label: 'Office / open plan',          hazard: 'LH',  detector: 'smoke', ambient: 50, sleeping: false, spk: true },
  meeting:    { label: 'Meeting / boardroom',         hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: false, spk: true },
  corridor:   { label: 'Corridor / passage',          hazard: 'LH',  detector: 'smoke', ambient: 50, sleeping: false, spk: true },
  lobby:      { label: 'Lobby / foyer / reception',   hazard: 'LH',  detector: 'smoke', ambient: 55, sleeping: false, spk: true },
  living:     { label: 'Residential living / dining', hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: false, spk: true },
  bedroom:    { label: 'Bedroom (sleeping area)',     hazard: 'LH',  detector: 'smoke', ambient: 35, sleeping: true,  spk: true },
  hotelroom:  { label: 'Hotel / boarding room',       hazard: 'LH',  detector: 'smoke', ambient: 40, sleeping: true,  spk: true },
  ward:       { label: 'Hospital / aged-care ward',   hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: true,  spk: true },
  classroom:  { label: 'Classroom',                   hazard: 'LH',  detector: 'smoke', ambient: 55, sleeping: false, spk: true },
  bathroom:   { label: 'Bathroom / toilet / ensuite', hazard: 'LH',  detector: 'none',  ambient: 45, sleeping: false, spk: false },
  stair:      { label: 'Fire-isolated stair',         hazard: 'LH',  detector: 'smoke', ambient: 45, sleeping: false, spk: true },
  restaurant: { label: 'Restaurant / café dining',    hazard: 'LH',  detector: 'smoke', ambient: 65, sleeping: false, spk: true },
  kitchen:    { label: 'Commercial kitchen',          hazard: 'OH1', detector: 'heat',  ambient: 70, sleeping: false, spk: true },
  kitchenette:{ label: 'Residential kitchen / kitchenette', hazard: 'LH', detector: 'heat', ambient: 50, sleeping: false, spk: false },
  laundry:    { label: 'Laundry',                     hazard: 'OH1', detector: 'heat',  ambient: 60, sleeping: false, spk: true },
  comms:      { label: 'Comms / electrical room',     hazard: 'OH1', detector: 'smoke', ambient: 60, sleeping: false, spk: true },
  plant:      { label: 'Plant room',                  hazard: 'OH1', detector: 'heat',  ambient: 80, sleeping: false, spk: true },
  retail:     { label: 'Retail shop',                 hazard: 'OH2', detector: 'smoke', ambient: 60, sleeping: false, spk: true },
  carpark:    { label: 'Car park',                    hazard: 'OH2', detector: 'heat',  ambient: 70, sleeping: false, spk: true },
  store:      { label: 'Storage room (general)',      hazard: 'OH2', detector: 'smoke', ambient: 50, sleeping: false, spk: true },
  dept:       { label: 'Department store',            hazard: 'OH3', detector: 'smoke', ambient: 65, sleeping: false, spk: true },
  workshop:   { label: 'Workshop / light manufacturing', hazard: 'OH3', detector: 'heat', ambient: 75, sleeping: false, spk: true },
  warehouse:  { label: 'Warehouse (high-piled storage)', hazard: 'HHS', detector: 'smoke', ambient: 65, sleeping: false, spk: true },
  process:    { label: 'Industrial process area',     hazard: 'HHP', detector: 'heat',  ambient: 85, sleeping: false, spk: true },
};

export const DEFAULT_ROOM_TYPE = 'office';
