/** One prompt: `q` has a `_____` blank, `a` fills it truthfully, `also` lists other spellings of `a`, `fakes` are house lies used when too few players wrote one. */
export interface Question {
  q: string;
  a: string;
  also?: readonly string[];
  fakes: readonly [string, string];
}

export const QUESTIONS: readonly Question[] = [
  { q: 'The national animal of Scotland is the _____.', a: 'unicorn', fakes: ['red squirrel', 'highland cow'] },
  { q: 'A group of flamingos is called a _____.', a: 'flamboyance', fakes: ['blush', 'parade'] },
  { q: 'The dot over a lowercase i is called a _____.', a: 'tittle', fakes: ['pip', 'speck'] },
  { q: 'In 1932 the Australian army lost a "war" against _____.', a: 'emus', fakes: ['rabbits', 'kangaroos'] },
  { q: 'The man who designed the Pringles can had his ashes buried in _____.', a: 'a Pringles can', fakes: ['a potato field', 'his factory wall'] },
  { q: 'Wombat droppings are shaped like _____.', a: 'cubes', fakes: ['pyramids', 'spirals'] },
  { q: 'The plastic tip of a shoelace is called an _____.', a: 'aglet', fakes: ['ferrin', 'eyelock'] },
  { q: 'Bubble wrap was first invented to be sold as _____.', a: 'wallpaper', fakes: ['raincoat lining', 'mattress padding'] },
  { q: 'The first thing ever sold on eBay was a broken _____.', a: 'laser pointer', fakes: ['fax machine', 'pinball machine'] },
  { q: 'In Switzerland you may not keep just one _____, because it would get lonely.', a: 'guinea pig', fakes: ['hamster', 'tortoise'] },
  { q: 'An octopus has three _____.', a: 'hearts', fakes: ['stomachs', 'eyelids'] },
  { q: 'Hawaiian pizza was invented in _____.', a: 'Canada', fakes: ['Australia', 'New Jersey'] },
  { q: 'A baby puffin is called a _____.', a: 'puffling', fakes: ['puffkin', 'beaklet'] },
  { q: 'The official state sport of Maryland is _____.', a: 'jousting', fakes: ['crab racing', 'croquet'] },
  { q: 'In 1923 the jockey Frank Hayes won a horse race even though he was _____.', a: 'dead', fakes: ['asleep', 'blindfolded'] },
  { q: 'The tiny pocket inside the front pocket of jeans was made to hold a _____.', a: 'pocket watch', fakes: ['snuff tin', 'train ticket'] },
  { q: 'Nintendo was founded in 1889 to sell _____.', a: 'playing cards', fakes: ['rice cookers', 'toy trains'] },
  { q: 'The longest recorded flight of a chicken lasted _____ seconds.', a: '13', also: ['thirteen'], fakes: ['4', '31'] },
  { q: 'For years a cat named Stubbs was the honorary _____ of Talkeetna, Alaska.', a: 'mayor', fakes: ['sheriff', 'postmaster'] },
  { q: 'The first webcam was set up to keep an eye on a _____.', a: 'coffee pot', fakes: ['fish tank', 'bike shed'] },
  { q: 'The only letter that appears in no US state name is _____.', a: 'Q', fakes: ['X', 'Z'] },
  { q: 'Ancient Romans washed their laundry with _____.', a: 'urine', fakes: ['vinegar', 'goat milk'] },
  { q: 'Sea otters hold hands while they _____, so they do not drift apart.', a: 'sleep', fakes: ['eat', 'groom'] },
  { q: 'A day on Venus is longer than its _____.', a: 'year', fakes: ['summer', 'month'] },
  { q: 'The shortest war in history, between Britain and Zanzibar, lasted about 38 _____.', a: 'minutes', fakes: ['hours', 'seconds'] },
  { q: 'In the 1830s ketchup was sold as a _____.', a: 'medicine', fakes: ['hair tonic', 'shoe polish'] },
  { q: 'Botanically, bananas are berries but _____ are not.', a: 'strawberries', fakes: ['blueberries', 'grapes'] },
  { q: 'The King of Hearts is the only king in a deck of cards without a _____.', a: 'moustache', also: ['mustache'], fakes: ['sword', 'crown'] },
  { q: 'A crocodile cannot stick out its _____.', a: 'tongue', fakes: ['claws', 'elbows'] },
  { q: "St. Paul, Alberta built the world's first landing pad for _____.", a: 'UFOs', fakes: ['hot air balloons', "Santa's sleigh"] },
  { q: 'The Michelin restaurant guide was started by a company that sells _____.', a: 'tires', also: ['tyres', 'tire', 'tyre'], fakes: ['road maps', 'kitchen knives'] },
  { q: 'Cows get stressed when they are separated from their _____.', a: 'best friend', fakes: ['favourite field', 'own reflection'] },
  { q: 'The Guinness Book of Records was created to settle arguments in _____.', a: 'pubs', fakes: ['courtrooms', 'schoolyards'] },
  { q: 'In Japan, farmers grow square _____.', a: 'watermelons', fakes: ['eggs', 'oranges'] },
  { q: "A shrimp's heart is in its _____.", a: 'head', fakes: ['tail', 'back legs'] },
  { q: 'A group of owls is called a _____.', a: 'parliament', fakes: ['hush', 'study'] },
  { q: 'Finland hosts the world championship of carrying your _____.', a: 'wife', fakes: ['sauna', 'grandmother'] },
  { q: 'The can opener was invented 48 years after the _____.', a: 'can', fakes: ['fork', 'corkscrew'] },
  { q: 'The official bird of Redondo Beach, California is the _____.', a: 'Goodyear Blimp', fakes: ['rubber duck', 'beach kite'] },
  { q: "Australia's Lake Hillier is naturally bright _____.", a: 'pink', fakes: ['orange', 'purple'] },
];
