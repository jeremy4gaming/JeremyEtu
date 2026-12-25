// What the menus show of the progression. The page reads it as it is: its types are in Islands/Journey/Models/.
import {
    ACHIEVEMENTS,
    BIOMES,
    CHAPTERS,
    COSMETICS,
    MEDALS,
    STAR_REWARDS,
    achievementById,
    chapterById,
    levelForXp,
    medalOf,
    missionById,
    starsForXp,
    titleFor,
    xpForLevel,
    xpToReachLevel,
    type CosmeticFeat,
    type CosmeticSlot,
} from '../catalog.ts';
import { chapterOf, recordOf, type Save } from '../save/shape.ts';
import { recordView } from './libre.ts';
import { missionCards } from './missions.ts';
import { isChapterOpen } from './voyage.ts';

function profileView({ profile: { xp } }: Save) {
    const level = levelForXp(xp);
    const stars = starsForXp(xp);
    // Nothing more is needed at the last level.
    const needed = xpForLevel(level);
    return { level, into: needed > 0 ? xp - xpToReachLevel(level) : 0, needed, stars, title: titleFor(level, stars) };
}

export const progressView = (save: Save) => ({
    profile: profileView(save),
    missions: missionCards(save),
    biomes: BIOMES.map(({ levelId, hint }) => ({
        levelId,
        unlocked: save.unlocks.biomes.includes(levelId),
        hint,
        record: recordView(recordOf(save, levelId)),
    })),
    chapters: CHAPTERS.map(({ id, numeral, title, levelId, time, arrival, memories }) => ({
        id,
        numeral,
        title,
        levelId,
        time,
        arrival,
        unlocked: isChapterOpen(save, id),
        completed: chapterOf(save, id).done,
        memoriesFound: chapterOf(save, id).memories.filter(Boolean).length,
        memoriesTotal: memories,
        bestSeconds: chapterOf(save, id).bestSeconds,
    })),
    medals: MEDALS.map(({ tier, name, score }) => ({ tier, name, score })),
    unseen: save.cosmetics.unseen.length,
    achievements: { unlocked: save.achievements.length, total: ACHIEVEMENTS.length },
});

const SLOT_LABELS: Readonly<Record<CosmeticSlot, string>> = {
    outfit: 'Tenues',
    board: 'Planches',
    scarf: 'Écharpes',
    trail: 'Traînées',
};

export const collectionView = (save: Save) => ({
    cosmetics: COSMETICS.map(({ id, slot, name, color, feat }) => ({
        id,
        slotLabel: SLOT_LABELS[slot],
        name,
        color,
        owned: save.cosmetics.owned.includes(id),
        equipped: save.cosmetics.equipped[slot] === id,
        unseen: save.cosmetics.unseen.includes(id),
        /** How to get it. */
        hint: feat && !save.cosmetics.owned.includes(id) ? hintFor(feat) : null,
    })),
    achievements: ACHIEVEMENTS.map(({ id, name, text, xp, hidden }) => {
        const unlocked = save.achievements.includes(id);
        const known = unlocked || !hidden;
        return { id, name: known ? name : '???', text: known ? text : 'Un succès discret.', xp, unlocked };
    }),
    records: BIOMES.flatMap(({ levelId, name }) => {
        const record = recordView(recordOf(save, levelId));
        return record ? [{ name, record }] : [];
    }),
    lifetime: save.lifetime,
    stars: starsForXp(save.profile.xp),
    starRewards: STAR_REWARDS.map((reward) => ({ ...reward, reached: starsForXp(save.profile.xp) >= reward.stars })),
});

function hintFor(feat: CosmeticFeat): string {
    switch (feat.kind) {
        case 'level':
            return `Atteindre le niveau ${feat.level}.`;
        case 'stars':
            return `Gagner ${feat.stars} étoiles (au-delà du niveau 20).`;
        case 'medal': {
            const medal = medalOf(feat.tier)?.name;
            if (feat.count > 1) return `Médaille ${medal} (ou mieux) sur ${feat.count} horizons, en Libre.`;
            return `Une médaille ${medal}${feat.tier < MEDALS.length ? ' (ou mieux)' : ''} en Libre.`;
        }
        case 'mission':
            return `Mission : « ${missionById(feat.id).text} »`;
        case 'achievement':
            return `Succès « ${achievementById(feat.id).name} ».`;
        case 'chapter': {
            const { numeral, title } = chapterById(feat.id);
            return `Terminer le chapitre ${numeral} — ${title}.`;
        }
        case 'memories':
            return 'Retrouver tous les souvenirs du Voyage.';
    }
}
