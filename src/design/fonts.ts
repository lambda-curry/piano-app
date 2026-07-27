// Typefaces, self-hosted.
//
// The app is installable and expected to work at a piano with no network, so
// these are bundled rather than fetched. Latin subsets and only the weights the
// design actually uses — every extra weight is another file to fetch on a phone
// that may be on a bad connection the first time it loads.

// Condensed caps: labels, meta, anything tracked-out and uppercase.
import '@fontsource/barlow-condensed/latin-300.css';
import '@fontsource/barlow-condensed/latin-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';

// Serif: piece titles and anything that should read as printed matter.
import '@fontsource/spectral/latin-400.css';
import '@fontsource/spectral/latin-500.css';
import '@fontsource/spectral/latin-600.css';

// Mono: figures, percentages, counts — anything that shouldn't shift width as
// it changes during practice.
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
