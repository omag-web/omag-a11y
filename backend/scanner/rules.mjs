// Plain-language wording for the automated checks a town website most often fails.
// Keyed by axe-core rule id. Anything not listed falls back to axe's own wording.
// "fix" is written for a clerk using a site builder (Squarespace, Wix, CivicPlus, WordPress).

export const RULES = {
  'color-contrast': {
    title: 'Some text is too light to read against its background',
    why: 'People with low vision, older residents, or anyone on a phone in bright sun may not be able to read it.',
    fix: 'Darken the text color or the background (or both) in your site styles. One style change usually fixes every page that uses it. Aim for a contrast ratio of at least 4.5 to 1.',
  },
  'image-alt': {
    title: 'Images have no description (alt text)',
    why: 'Screen readers announce these as just "image" or read out the file name, so blind visitors miss what the picture shows.',
    fix: 'In your site editor, open each image and fill in the "alt text" or "image description" field. If an image is purely decorative, mark it as decorative instead.',
  },
  'link-name': {
    title: 'Some links have no readable name',
    why: 'Screen readers announce these as "link" with no hint of where they go. This usually happens with icon-only links like social media logos.',
    fix: 'Add a text label to each icon link (for example "Facebook page"). Most site builders have a field for this on social icons and image links.',
  },
  'button-name': {
    title: 'Some buttons have no readable name',
    why: 'A screen reader user hears "button" with no idea what it does.',
    fix: 'Give each button visible text, or an accessible label if it only shows an icon (like a search magnifying glass or menu icon).',
  },
  label: {
    title: 'Form boxes have no labels',
    why: 'A screen reader announces "edit text, blank" with no clue whether to type a name, an address, or a phone number.',
    fix: 'Give every form field a visible label. If the form comes from an outside service (payments, permits, work orders), send this finding to that vendor.',
  },
  'select-name': {
    title: 'Drop-down menus in forms have no labels',
    why: 'Screen reader users can\'t tell what the drop-down is asking for.',
    fix: 'Add a label to each drop-down field in the form editor, or ask the form vendor to.',
  },
  'html-has-lang': {
    title: 'Pages don\'t say what language they\'re in',
    why: 'Screen readers may read English text with the wrong pronunciation rules.',
    fix: 'Set the site language to English in your site settings. If you can\'t, ask your web vendor to add lang="en" to the page template. It\'s a one-line fix for the whole site.',
  },
  'html-lang-valid': {
    title: 'The page language setting is invalid',
    why: 'Screen readers may use the wrong pronunciation.',
    fix: 'Ask your web vendor to set the page language to a valid code such as "en".',
  },
  'document-title': {
    title: 'Pages are missing a title',
    why: 'The title is the first thing a screen reader announces and what shows in browser tabs and search results.',
    fix: 'Give each page a clear title in its page settings, such as "Pay Your Utility Bill | Town of Example".',
  },
  'heading-order': {
    title: 'Headings skip levels',
    why: 'Many screen reader users jump between headings to skim a page. Skipped levels make the page structure confusing.',
    fix: 'Use heading sizes in order (Heading 1, then 2, then 3). Don\'t pick a heading level just for its font size.',
  },
  'page-has-heading-one': {
    title: 'Pages have no main heading',
    why: 'Screen reader users jump to the main heading to find where the content starts.',
    fix: 'Make sure each page has one Heading 1 that says what the page is about.',
  },
  'empty-heading': {
    title: 'Some headings are empty',
    why: 'Screen readers announce a heading with nothing in it, which is confusing.',
    fix: 'Delete empty heading blocks, or put text in them.',
  },
  'list': {
    title: 'Some lists aren\'t built as real lists',
    why: 'Screen readers can\'t tell people how many items a list has.',
    fix: 'Use the editor\'s bulleted or numbered list tool rather than typing dashes or numbers by hand.',
  },
  listitem: {
    title: 'Some list items aren\'t inside a list',
    why: 'Screen readers can\'t announce the list structure correctly.',
    fix: 'Rebuild these with the editor\'s list tool, or ask your web vendor to fix the template.',
  },
  'frame-title': {
    title: 'Embedded content (maps, videos, calendars) has no title',
    why: 'A screen reader user can\'t tell what the embedded box contains before entering it.',
    fix: 'Add a title attribute to each embed, such as title="Map of City Hall". If you paste embed code, add it there.',
  },
  'link-in-text-block': {
    title: 'Links inside paragraphs only stand out by color',
    why: 'People who are colorblind may not see that the words are a link.',
    fix: 'Underline links within body text in your site styles.',
  },
  'meta-viewport': {
    title: 'Visitors can\'t zoom in on phones',
    why: 'People with low vision need to pinch-zoom to read.',
    fix: 'Ask your web vendor to remove "user-scalable=no" or "maximum-scale=1" from the page template.',
  },
  'duplicate-id-aria': {
    title: 'Some page elements share the same ID',
    why: 'Screen readers can attach the wrong label to a field or control.',
    fix: 'This is usually in the site template or a widget. Send this finding to your web vendor.',
  },
  'aria-hidden-focus': {
    title: 'Hidden items can still be reached with the keyboard',
    why: 'Keyboard users land on things they can\'t see, and screen readers say nothing.',
    fix: 'This is usually a menu or pop-up in the template. Send this finding to your web vendor.',
  },
  'svg-img-alt': {
    title: 'Graphics (icons or logos) have no description',
    why: 'Screen readers skip them or announce them without meaning.',
    fix: 'Add a description to meaningful graphics, or mark decorative ones as hidden from screen readers.',
  },
  'role-img-alt': {
    title: 'Some images have no description',
    why: 'Screen readers can\'t tell people what the image shows.',
    fix: 'Add a text description to each meaningful image.',
  },
  'input-image-alt': {
    title: 'Image buttons have no description',
    why: 'A screen reader user can\'t tell what the button does.',
    fix: 'Add alt text describing the action (for example "Search").',
  },
  'object-alt': {
    title: 'Embedded objects have no text description',
    why: 'Screen reader users get no information about the embedded content.',
    fix: 'Add a text alternative or replace the embed with an accessible version.',
  },
  'video-caption': {
    title: 'Videos have no captions',
    why: 'Deaf and hard-of-hearing residents can\'t follow the video.',
    fix: 'Turn on and review captions on YouTube or Vimeo before embedding, or upload a caption file.',
  },
  'nested-interactive': {
    title: 'Some clickable items are nested inside other clickable items',
    why: 'Screen readers and keyboards can\'t reach the inner control reliably.',
    fix: 'Usually a template or widget issue. Send this finding to your web vendor.',
  },
  'scrollable-region-focusable': {
    title: 'Some scrolling boxes can\'t be scrolled with a keyboard',
    why: 'People who don\'t use a mouse can\'t read the hidden content.',
    fix: 'Send this finding to your web vendor so the box can receive keyboard focus.',
  },
  'aria-allowed-attr': {
    title: 'Some elements use accessibility settings incorrectly',
    why: 'Screen readers may announce the wrong thing.',
    fix: 'Usually in a theme or widget. Send this finding to your web vendor.',
  },
  'aria-required-children': {
    title: 'Some menus or tabs are missing required parts',
    why: 'Screen readers can\'t describe how the menu or tabs work.',
    fix: 'Usually in a theme or widget. Send this finding to your web vendor.',
  },
  'aria-required-parent': {
    title: 'Some menu or tab items are missing their container',
    why: 'Screen readers can\'t describe how the menu or tabs work.',
    fix: 'Usually in a theme or widget. Send this finding to your web vendor.',
  },
  'td-headers-attr': {
    title: 'Some data tables have broken header links',
    why: 'Screen reader users can\'t tell which column or row a cell belongs to.',
    fix: 'Rebuild the table with the editor\'s table tool, with a header row.',
  },
  'th-has-data-cells': {
    title: 'Some table headers don\'t match any data',
    why: 'Screen readers announce the table structure incorrectly.',
    fix: 'Rebuild the table with a single header row, or ask your web vendor.',
  },
};

// Rules axe marks "best-practice" are useful but not WCAG requirements; we keep only WCAG ones.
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
  return {
    title: r?.title || violation.help,
    why: r?.why || violation.description,
    fix: r?.fix || 'See the technical details below, or send this finding to your web vendor.',
  };
}

// Higher = shown earlier. Mirrors axe impact levels.
export const IMPACT_WEIGHT = { critical: 4, serious: 3, moderate: 2, minor: 1 };
