/** What goes under the hammer. A lot's place in this list is its row on art/lots.png; its worth is drawn between `lo` and `hi`. */
export interface Lot {
  name: string;
  pitch: string;
  lo: number;
  hi: number;
}

export const LOTS: readonly Lot[] = [
  { name: 'Slightly Used Balloon', pitch: 'Holds most of its original air.', lo: 5, hi: 60 },
  { name: 'Bell Nobody Asked For', pitch: 'Loud. Very loud.', lo: 10, hi: 70 },
  { name: 'Bomb, Probably a Dud', pitch: 'The fuse is only decorative. We think.', lo: 5, hi: 90 },
  { name: 'Mystery Chest', pitch: 'Locked. Rattles when shaken.', lo: 20, hi: 95 },
  { name: 'Crate of More Crates', pitch: 'Crates all the way down.', lo: 5, hi: 50 },
  { name: 'Suspiciously Big Gem', pitch: 'Certified by the seller.', lo: 15, hi: 95 },
  { name: 'Regifted Gift', pitch: 'Third owner. Never opened.', lo: 10, hi: 80 },
  { name: 'Key to Something', pitch: 'The something is not included.', lo: 5, hi: 75 },
  { name: 'Unlabelled Potion', pitch: 'Drink at your own risk.', lo: 10, hi: 85 },
  { name: 'Pre-Shaken Soda', pitch: 'Open it outdoors.', lo: 5, hi: 45 },
  { name: 'Emotional Support Spring', pitch: 'Always bounces back.', lo: 5, hi: 55 },
  { name: 'Participation Trophy', pitch: 'Awarded to everyone, owned by one.', lo: 15, hi: 90 },
  { name: 'Occupied Beehive', pitch: 'The tenants come with it.', lo: 10, hi: 80 },
  { name: 'One-Way Boomerang', pitch: 'Has not come back yet.', lo: 5, hi: 60 },
  { name: 'Lonely Boxing Glove', pitch: 'Lefties only.', lo: 10, hi: 65 },
  { name: 'Fishing Rod, No Fish', pitch: 'Patience sold separately.', lo: 10, hi: 70 },
  { name: 'Leaky Watering Can', pitch: 'Waters your shoes first.', lo: 5, hi: 50 },
  { name: 'Retired Racing Turtle', pitch: 'Undefeated since nobody raced it.', lo: 20, hi: 95 },
  { name: 'Corgi With Opinions', pitch: 'House trained, mostly.', lo: 25, hi: 95 },
  { name: 'Very Round Chick', pitch: 'More circle than bird.', lo: 15, hi: 85 },
];
