/** The word bank: each topic is shown to the whole room, one of its words is the secret. */
export interface Topic {
  name: string;
  words: readonly string[];
}

export const TOPICS: readonly Topic[] = [
  { name: 'Food', words: ['Pizza', 'Sushi', 'Pancakes', 'Tacos', 'Popcorn', 'Ice cream', 'Spaghetti', 'Burger'] },
  { name: 'Animals', words: ['Penguin', 'Giraffe', 'Octopus', 'Kangaroo', 'Owl', 'Dolphin', 'Hedgehog', 'Flamingo'] },
  { name: 'Places', words: ['Beach', 'Airport', 'Library', 'Casino', 'Hospital', 'Zoo', 'Cinema', 'Campsite'] },
  { name: 'Sports', words: ['Surfing', 'Bowling', 'Boxing', 'Golf', 'Skiing', 'Tennis', 'Karate', 'Fishing'] },
  { name: 'Jobs', words: ['Pilot', 'Chef', 'Dentist', 'Firefighter', 'Magician', 'Lifeguard', 'Astronaut', 'Farmer'] },
  { name: 'Around the house', words: ['Toaster', 'Pillow', 'Mirror', 'Umbrella', 'Candle', 'Fridge', 'Doorbell', 'Bathtub'] },
  { name: 'Holidays', words: ['Road trip', 'Cruise', 'Camping', 'Theme park', 'Safari', 'Ski trip', 'Honeymoon', 'Festival'] },
  { name: 'Music', words: ['Guitar', 'Drums', 'Karaoke', 'Trumpet', 'Piano', 'DJ', 'Violin', 'Choir'] },
  { name: 'Weather', words: ['Thunder', 'Rainbow', 'Snow', 'Fog', 'Heatwave', 'Tornado', 'Hail', 'Drizzle'] },
  { name: 'Party', words: ['Balloon', 'Confetti', 'Piñata', 'Cake', 'Fireworks', 'Disco ball', 'Costume', 'Toast'] },
  { name: 'Things that go', words: ['Submarine', 'Scooter', 'Tractor', 'Helicopter', 'Canoe', 'Train', 'Skateboard', 'Rocket'] },
  { name: 'Fairy tales', words: ['Dragon', 'Wizard', 'Mermaid', 'Pirate', 'Knight', 'Ghost', 'Vampire', 'Unicorn'] },
];
