import { Avatar, animals, colors, extras, outfits } from '../../../../packages/engine/avatar';
import { AvatarSprite } from '../../../../packages/engine/client/avatar';
import { GestureSurface } from '../../../../packages/engine/client/gestures';
import { storage } from '../storage';

const AVATAR = 'gameroom.avatar';

/** The parts of a look a player chooses, in the order the wardrobe lists them. */
const PARTS: Array<{ key: keyof Avatar; label: string; names: readonly string[] }> = [
  { key: 'animal', label: 'Animal', names: animals },
  { key: 'color', label: 'Color', names: colors.map(([name]) => name) },
  { key: 'outfit', label: 'Outfit', names: outfits },
  { key: 'accessory', label: 'Extra', names: extras },
];

const pick = (options: readonly unknown[]) => Math.floor(Math.random() * options.length);
export const randomAvatar = (): Avatar => ({
  animal: pick(animals),
  color: pick(colors),
  outfit: pick(outfits),
  accessory: pick(extras),
});

/** The look this phone used last, or a random one the first time. */
export function storedAvatar(): Avatar {
  try {
    const stored = Avatar.safeParse(JSON.parse(storage.get(AVATAR) ?? 'null'));
    if (stored.success) return stored.data;
  } catch {
    // not JSON: start over
  }
  return randomAvatar();
}
export const storeAvatar = (avatar: Avatar) => storage.set(AVATAR, JSON.stringify(avatar));

/**
 * Where a player builds their character. All gestures and no buttons: tap the character to shuffle it, swipe or tap
 * a row to change that part. `takenColors` are the ones other players in the room have, which the colour row skips.
 */
export function Wardrobe({
  avatar,
  onChange,
  takenColors = [],
}: {
  avatar: Avatar;
  onChange: (avatar: Avatar) => void;
  takenColors?: readonly number[];
}) {
  return (
    <div className="wardrobe">
      <GestureSurface
        className="wardrobe__me"
        data-testid="wardrobe-shuffle"
        aria-label="Your character. Tap to shuffle."
        onTap={() => onChange(randomAvatar())}
      >
        <AvatarSprite avatar={avatar} action="idle" play />
        <span className="wardrobe__hint">Tap to shuffle</span>
      </GestureSurface>
      {PARTS.map(({ key, label, names }) => {
        const step = (by: number) => {
          const at = (n: number) => (avatar[key] + n * by + names.length * n) % names.length;
          const free = names.findIndex((_, i) => key !== 'color' || !takenColors.includes(at(i + 1)));
          if (free >= 0) onChange({ ...avatar, [key]: at(free + 1) });
        };
        return (
          <GestureSurface
            key={key}
            className="wardrobe__part"
            data-testid={`wardrobe-${key}`}
            aria-label={`${label}: ${names[avatar[key]]}. Swipe to change.`}
            onSwipe={(dir) => step(dir === 'left' || dir === 'up' ? 1 : -1)}
            onTap={() => step(1)}
          >
            <span className="wardrobe__label">{label}</span>
            <span className="wardrobe__value">{names[avatar[key]]}</span>
            <span className="wardrobe__dots" aria-hidden>
              {names.map((name, i) => (
                <i key={name} className={i === avatar[key] ? 'on' : undefined} />
              ))}
            </span>
          </GestureSurface>
        );
      })}
    </div>
  );
}
