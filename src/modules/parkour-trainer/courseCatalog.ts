export interface CourseInfo {
  title: string;
  difficulty: 'leicht' | 'mittel' | 'schwer' | 'extrem';
  length: 'kurz' | 'mittel' | 'lang';
  description: string;
}

// Keep the original IDs in playlists. Only the displayed names and layouts change.
export const courseInfo = {
  'classic-speed': {
    title: 'Classic Speed', difficulty: 'leicht', length: 'kurz',
    description: 'Lerne das Abspringen an der Kante. Auf zwei Dreierlücken folgen versetzte Trittsteine.',
  },
  'momentum-flow': {
    title: 'Momentum & 4-Block Flow', difficulty: 'mittel', length: 'mittel',
    description: 'Nimm Tempo aus dem Anlauf mit. Vierer springen sich im Rhythmus leichter, vor den Stufen zählt die Absprungkante.',
  },
  'neo-precision': {
    title: 'Neo Precision', difficulty: 'schwer', length: 'kurz',
    description: 'Steuere im Sprung um einzelne und doppelte Wände. Finde danach die Außenlinie um zwei rechtwinklige Ecken.',
  },
  'headhitter-sprint': {
    title: 'Headhitter Sprint', difficulty: 'mittel', length: 'mittel',
    description: 'Nutze die niedrigen Decken für kurze Sprint-Jumps und springe am Tunnelausgang frei über die Lücken.',
  },
  'wall-block-parkour': {
    title: 'Wall Block Parkour', difficulty: 'mittel', length: 'mittel',
    description: 'Baue im Lauf an den blauen Seitenwänden. Wechsle die Seite und lande in jedem Abschnitt auf einem eigenen Block.',
  },
  'ladder-water-parkour': {
    title: 'Ladder & Water Precision', difficulty: 'mittel', length: 'mittel',
    description: 'Springe an eine Leiter, fange den ersten Fall mit einer eigenen Leiter ab und setze beim zweiten Drop Wasser.',
  },
  'bedwars-rush': {
    title: 'BedWars Rush Path', difficulty: 'mittel', length: 'lang',
    description: 'Sprinte von der roten Basis über schmale Brücken zur Mitte. Rette dich an den abgebrochenen Kanten bis zur blauen Basis.',
  },
  'triple-neo-ice': {
    title: 'Triple-Neo & Ice/Edge Technical', difficulty: 'extrem', length: 'mittel',
    description: 'Umrunde eine drei Blöcke tiefe Wand, kontrolliere den Schwung auf Eis und triff die schmalen Ecklandungen.',
  },
  'vertical-tower': {
    title: 'Vertical Tower Climb', difficulty: 'schwer', length: 'mittel',
    description: 'Steige spiralförmig um den Turmkern auf. Wechsle nach jeder Landung die Richtung und verlängere die schmalen Absätze.',
  },
  'bedwars-gauntlet': {
    title: 'BedWars Gauntlet Marathon', difficulty: 'extrem', length: 'lang',
    description: 'Verbinde Sprint, Wall-Blocks und einen TNT-Boost mit einem Doppel-Neo, einem Leiter-Clutch und einem Wasser-MLG.',
  },
} as const satisfies Record<string, CourseInfo>;

export type CourseId = keyof typeof courseInfo;
export const courseIds = Object.keys(courseInfo) as CourseId[];
