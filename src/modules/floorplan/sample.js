// A small sample floor so new users can see the designer working.
import { uid } from '../../core/design.js';
import { ROOM_TYPES } from '../../standards/roomTypes.js';

const R = (name, type, x, y, w, h, extra = {}) => {
  const t = ROOM_TYPES[type];
  return {
    id: uid('r'), name, type, hazard: t.hazard, detector: t.detector, ambient: t.ambient, sleeping: t.sleeping,
    ewis: t.spk, sprinklers: true, ceilingHeight: 2.7,
    points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], ...extra,
  };
};

export function sampleRooms() {
  return [
    {
      id: uid('r'), name: 'Open Plan Office', type: 'office', hazard: 'LH', detector: 'smoke', ambient: 50, sleeping: false, ewis: true, sprinklers: true, ceilingHeight: 2.7,
      points: [{ x: 0, y: 0 }, { x: 22, y: 0 }, { x: 22, y: 9 }, { x: 12, y: 9 }, { x: 12, y: 15 }, { x: 0, y: 15 }],
    },
    R('Meeting 1', 'meeting', 22, 0, 6, 4.5),
    R('Meeting 2', 'meeting', 22, 4.5, 6, 4.5),
    R('Corridor', 'corridor', 12, 9, 16, 2),
    R('Kitchen', 'kitchenette', 12, 11, 5, 4),
    R('Comms', 'comms', 17, 11, 3, 4),
    R('Plant Room', 'plant', 20, 11, 4, 4, { ceilingHeight: 3.5 }),
    R('WC', 'bathroom', 24, 11, 4, 4),
    R('Store', 'store', 28, 0, 4, 9),
    R('Lobby', 'lobby', 28, 9, 4, 6),
  ];
}
