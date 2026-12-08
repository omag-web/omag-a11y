// Plain-English wording for each automated check, written for a city clerk or
// town manager who doesn't build websites. Keyed by axe-core rule id.
//
// Each entry:
//   title   what's wrong, in everyday words
//   why     what goes wrong for real people
//   affects who it affects (short labels shown as tags)
//   effort  'easy'   = a few minutes in the website editor
//           'medium' = takes some time, but no special skills
//           'vendor' = needs whoever built or hosts the website
//   owner   'you' | 'vendor' | 'either'
//   steps   what to do, in order
//
// Anything not listed falls back to GENERIC below, and axe's technical wording
// goes in the "for your web vendor" section of the report.

const BLIND = 'People who are blind';
const LOW_VISION = 'People with low vision';
const COLORBLIND = 'People who are colorblind';
const KEYBOARD = 'People who can\'t use a mouse';
const DEAF = 'People who are deaf or hard of hearing';
const OLDER = 'Older residents';
const PHONE = 'Anyone on a phone';
const EVERYONE = 'Everyone';

export const RULES = {
  'color-contrast': {
    title: 'Some text is hard to read because it\'s too light',
    why: 'Light gray text on white, or white text on a pale button, blurs together. Many residents can\'t read it, especially on a phone outside.',
    affects: [LOW_VISION, OLDER, PHONE],
    effort: 'easy',
    owner: 'either',
    steps: [
      'Open your website editor and find the site-wide color or style settings.',
      'Make the text color darker, or the background darker behind white text. Dark gray or black on white is always safe.',
      'Check the pages listed below. One style change often fixes every page at once.',
    ],
  },
  'image-alt': {
    title: 'Some pictures have no description',
    why: 'People who are blind use a "screen reader," a program that reads the page out loud. When a picture has no description, it says "image" or reads out a file name, and they miss what the picture shows.',
    affects: [BLIND],
    effort: 'easy',
    owner: 'you',
    steps: [
      'In your website editor, click the picture.',
      'Find the box called "alt text," "image description" or "alternative text."',
      'Type a short sentence saying what the picture shows, like "Mayor cutting the ribbon at the new library."',
      'If the picture is only decoration (a background pattern, a divider), mark it as "decorative" instead.',
    ],
  },
  'svg-img-alt': {
    title: 'Some icons or logos have no description',
    why: 'A screen reader (the program blind visitors use to hear the page) can\'t tell what these icons mean.',
    affects: [BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor. They\'ll need to add a short text label to each icon that means something, and hide the purely decorative ones.'],
  },
  'role-img-alt': {
    title: 'Some pictures have no description',
    why: 'A screen reader (the program blind visitors use to hear the page) can\'t say what these pictures show.',
    affects: [BLIND],
    effort: 'medium',
    owner: 'either',
    steps: [
      'Look at the pages listed below for pictures or graphics.',
      'Add a short description to each one in your website editor, or ask your web vendor if you can\'t find the setting.',
    ],
  },
  'input-image-alt': {
    title: 'Some picture buttons don\'t say what they do',
    why: 'A blind visitor hears "button" with no idea what happens if they press it.',
    affects: [BLIND],
    effort: 'easy',
    owner: 'either',
    steps: ['Give each picture button a description of its action, like "Search" or "Submit payment."'],
  },
  'link-name': {
    title: 'Some links don\'t say where they go',
    why: 'These are usually icons, like the Facebook or email logo. A blind visitor hears only "link," with no idea where it leads.',
    affects: [BLIND],
    effort: 'easy',
    owner: 'either',
    steps: [
      'Find the icon links on the pages listed below (social media icons are the usual culprits).',
      'In your editor, add a label to each one, like "Town of Example on Facebook."',
      'If you can\'t find a place to type a label, send this item to your web vendor.',
    ],
  },
  'button-name': {
    title: 'Some buttons don\'t say what they do',
    why: 'Buttons that show only an icon (like a magnifying glass or three lines for a menu) are announced as just "button." A blind visitor can\'t tell what they do.',
    affects: [BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor and ask them to add a label to each icon-only button, like "Search" or "Open menu."'],
  },
  label: {
    title: 'Some form boxes don\'t say what to type',
    why: 'When a blind visitor reaches these boxes, they hear "edit text, blank" with no clue whether to type a name, an address or a phone number. They can\'t fill out the form.',
    affects: [BLIND, OLDER],
    effort: 'medium',
    owner: 'either',
    steps: [
      'Open each form listed below in your website editor.',
      'Give every box a visible label above it, like "Your name" or "Street address." Don\'t rely on gray hint text inside the box.',
      'If the form comes from an outside company (online payments, permits, work orders), send this item to that company.',
    ],
  },
  'select-name': {
    title: 'Some drop-down menus don\'t say what they\'re for',
    why: 'A blind visitor can\'t tell what the drop-down is asking them to choose.',
    affects: [BLIND],
    effort: 'medium',
    owner: 'either',
    steps: ['Add a label above each drop-down in the form editor, or ask the company that provides the form.'],
  },
  'html-has-lang': {
    title: 'The website doesn\'t say what language it\'s in',
    why: 'Screen readers (the programs blind visitors use to hear pages) may mispronounce every word because they don\'t know the page is in English.',
    affects: [BLIND],
    effort: 'easy',
    owner: 'either',
    steps: [
      'Look in your website\'s general settings for "Language" and set it to English.',
      'If there\'s no such setting, send this item to your web vendor. It\'s a one-line fix that covers the whole site.',
    ],
  },
  'html-lang-valid': {
    title: 'The website\'s language setting is wrong',
    why: 'Screen readers may mispronounce words because the language setting isn\'t valid.',
    affects: [BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor and ask them to set the site language to English ("en").'],
  },
  'document-title': {
    title: 'Some pages have no title',
    why: 'The page title is what shows on the browser tab and in Google results, and it\'s the first thing a blind visitor hears. Without one, people can\'t tell which page they\'re on.',
    affects: [BLIND, EVERYONE],
    effort: 'easy',
    owner: 'you',
    steps: [
      'Open each page listed below in your website editor and find its page settings.',
      'Give it a clear title, like "Pay Your Water Bill | Town of Example."',
    ],
  },
  'frame-title': {
    title: 'Some maps, videos or calendars on your pages have no label',
    why: 'Embedded items like a Google map or a YouTube video need a short name. Without one, a blind visitor can\'t tell what the box contains.',
    affects: [BLIND],
    effort: 'medium',
    owner: 'either',
    steps: [
      'Find the maps, videos and calendars on the pages listed below.',
      'If you pasted in embed code, add title="…" with a short name, like title="Map to City Hall." Otherwise, ask your web vendor.',
    ],
  },
  'link-in-text-block': {
    title: 'Some links look the same as regular text',
    why: 'Links that are only a slightly different color are invisible to people who are colorblind. They can\'t tell the words are clickable.',
    affects: [COLORBLIND, LOW_VISION],
    effort: 'easy',
    owner: 'either',
    steps: ['In your site\'s style settings, turn on underlines for links in paragraphs. If you can\'t find the setting, ask your web vendor.'],
  },
  'meta-viewport': {
    title: 'People can\'t zoom in on phones',
    why: 'Pinching to zoom is blocked on your site. People with low vision need to zoom in to read.',
    affects: [LOW_VISION, PHONE],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor. It\'s a quick change to the site template that lets visitors zoom.'],
  },
  'video-caption': {
    title: 'Some videos have no captions',
    why: 'Without captions, residents who are deaf or hard of hearing can\'t follow the video, and neither can anyone watching with the sound off.',
    affects: [DEAF, EVERYONE],
    effort: 'medium',
    owner: 'you',
    steps: [
      'Open the video on YouTube or Vimeo and turn on automatic captions.',
      'Read through the captions and fix any mistakes (names and street names are often wrong).',
    ],
  },
  'list': {
    title: 'Some lists aren\'t set up as real lists',
    why: 'A blind visitor isn\'t told how many items are in the list or where it ends.',
    affects: [BLIND],
    effort: 'easy',
    owner: 'you',
    steps: ['Retype these lists using the bullet or number button in your editor, instead of typing dashes or numbers by hand.'],
  },
  listitem: {
    title: 'Some lists aren\'t set up as real lists',
    why: 'A blind visitor isn\'t told how many items are in the list or where it ends.',
    affects: [BLIND],
    effort: 'easy',
    owner: 'either',
    steps: ['Retype these lists with your editor\'s list button. If they\'re part of the menu or footer, ask your web vendor.'],
  },
  'empty-heading': {
    title: 'Some headings are blank',
    why: 'Blind visitors jump between headings to skim a page. Blank headings are confusing stops along the way.',
    affects: [BLIND],
    effort: 'easy',
    owner: 'you',
    steps: ['Delete the empty heading blocks on the pages listed below, or type the missing text into them.'],
  },
  'td-headers-attr': {
    title: 'Some tables are hard to follow without seeing them',
    why: 'A blind visitor can\'t tell which column or row a number belongs to.',
    affects: [BLIND],
    effort: 'medium',
    owner: 'either',
    steps: ['Rebuild these tables with your editor\'s table tool, with a header row on top. Or ask your web vendor.'],
  },
  'th-has-data-cells': {
    title: 'Some tables are hard to follow without seeing them',
    why: 'A blind visitor can\'t tell which column or row a number belongs to.',
    affects: [BLIND],
    effort: 'medium',
    owner: 'either',
    steps: ['Rebuild these tables with a single header row on top, or ask your web vendor.'],
  },
  'scrollable-region-focusable': {
    title: 'Some scrolling boxes only work with a mouse',
    why: 'People who use a keyboard instead of a mouse can\'t scroll these boxes to see what\'s inside.',
    affects: [KEYBOARD],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor.'],
  },
  'aria-hidden-focus': {
    title: 'Hidden parts of the page can still be reached by keyboard',
    why: 'People using a keyboard land on things they can\'t see, and screen readers say nothing. It\'s usually a menu or pop-up.',
    affects: [KEYBOARD, BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor.'],
  },
  'nested-interactive': {
    title: 'Some buttons are tucked inside other buttons',
    why: 'Keyboard users and blind visitors can\'t reliably reach the inner button.',
    affects: [KEYBOARD, BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor.'],
  },
  'duplicate-id-aria': {
    title: 'A behind-the-scenes setup problem can confuse screen readers',
    why: 'Two parts of the page share the same hidden name, so a screen reader can attach the wrong label to a form box or button.',
    affects: [BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor. It\'s usually in the site template or a plug-in.'],
  },
  'aria-allowed-attr': {
    title: 'A behind-the-scenes setup problem can confuse screen readers',
    why: 'Some parts of the page give screen readers the wrong information, so blind visitors may hear something that doesn\'t match the page.',
    affects: [BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor. It\'s usually in the site theme or a plug-in.'],
  },
  'aria-required-children': {
    title: 'Some menus or tabs don\'t work with screen readers',
    why: 'A blind visitor can\'t tell how the menu or tabs work, or what\'s in them.',
    affects: [BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor.'],
  },
  'aria-required-parent': {
    title: 'Some menus or tabs don\'t work with screen readers',
    why: 'A blind visitor can\'t tell how the menu or tabs work, or what\'s in them.',
    affects: [BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor.'],
  },
  'object-alt': {
    title: 'Some embedded items have no description',
    why: 'A blind visitor gets no information about what this embedded item is.',
    affects: [BLIND],
    effort: 'vendor',
    owner: 'vendor',
    steps: ['Send this item to your web vendor, or replace the embedded item with a link to the same content.'],
  },
};

const GENERIC = {
  why: 'This is a technical problem in how the page is built. It can make the page hard or impossible to use for people who rely on screen readers (programs that read pages out loud) or a keyboard instead of a mouse.',
  affects: [BLIND, KEYBOARD],
  effort: 'vendor',
  owner: 'vendor',
  steps: ['Send this item to your web vendor. The technical details they\'ll need are in the "For your web vendor" section.'],
};

// Only checks that are part of the federal standard (WCAG 2.1 AA) are run.
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** "wcag143" -> "1.4.3" */
export function wcagFromTags(tags = []) {
  return tags
    .map((t) => t.match(/^wcag(\d)(\d)(\d+)$/))
    .filter(Boolean)
    .map((m) => `${m[1]}.${m[2]}.${m[3]}`);
}

export function describeRule(violation) {
  const r = RULES[violation.id];
  const base = r || { ...GENERIC, title: 'A technical problem your web vendor needs to fix' };
  return {
    title: base.title,
    why: base.why,
    affects: base.affects,
    effort: base.effort,
    owner: base.owner,
    steps: base.steps,
    fix: base.steps.join(' '),
    plainLanguage: !!r,
  };
}

// Higher = shown earlier. Mirrors axe impact levels.
export const IMPACT_WEIGHT = { critical: 4, serious: 3, moderate: 2, minor: 1 };
