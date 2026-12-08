import type { Metadata } from 'next';

import { PageHeader } from '@/components/ui/PageHeader';

export const metadata: Metadata = { title: 'Typography' };

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const NUMERALS = '0123456789';

export default function TypographyPage() {
  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <PageHeader eyebrow="Design language" title="Typography">
          Three self-hosted families with one job each: a geometric wordmark, a precise interface
          voice, and quiet reading text.
        </PageHeader>

        <div className="ae-specimen">
          <section className="ae-card" aria-labelledby="type-display">
            <h2 className="ae-card__title" id="type-display">
              Orbitron · display
            </h2>
            <p className="ae-specimen__sample ae-specimen__display">A E</p>
            <p className="ae-specimen__sample ae-specimen__interface">{ALPHABET}</p>
            <p className="ae-specimen__sample ae-specimen__interface ae-numeric">{NUMERALS}</p>
            <p className="ae-specimen__meta">
              Used for the wordmark only. Wide geometric capitals at large sizes; never used for
              body text.
            </p>
          </section>

          <section className="ae-card" aria-labelledby="type-interface">
            <h2 className="ae-card__title" id="type-interface">
              Oxanium · interface
            </h2>
            <p className="ae-specimen__sample ae-specimen__interface">
              Titles, labels, timestamps and numerals
            </p>
            <p className="ae-specimen__sample ae-specimen__interface">
              The quiet machinery behind a simple conversation.
            </p>
            <p className="ae-specimen__meta">
              A geometric sans with squared terminals. Used for headings, eyebrows, metadata and
              tabular numerals.
            </p>
          </section>

          <section className="ae-card" aria-labelledby="type-body">
            <h2 className="ae-card__title" id="type-body">
              Inter · body
            </h2>
            <p className="ae-specimen__sample ae-specimen__body">
              A E keeps the conversation in focus. Messages use a variable Inter face at comfortable
              line length, with generous spacing and restrained contrast. Long passages remain
              readable on a 414-pixel iPhone XR viewport and scale without horizontal overflow on
              tablets and desktops.
            </p>
            <p className="ae-specimen__meta">
              Optimised for screen reading. Fallback stack: system UI, then sans-serif.
            </p>
          </section>

          <section className="ae-card" aria-labelledby="type-licences">
            <h2 className="ae-card__title" id="type-licences">
              Licences and provenance
            </h2>
            <ul className="ae-list">
              <li>Orbitron — SIL Open Font License 1.1 (src/assets/fonts/OFL-Orbitron.txt).</li>
              <li>Oxanium — SIL Open Font License 1.1 (src/assets/fonts/OFL-Oxanium.txt).</li>
              <li>Inter — SIL Open Font License 1.1 (src/assets/fonts/OFL-Inter.txt).</li>
              <li>
                All three are installed from the Fontsource distribution and self-hosted through
                next/font; no request leaves the origin for type.
              </li>
            </ul>
            <p className="ae-specimen__meta">
              The owner&apos;s reference image was not available in the workspace when this
              foundation was built, so these licensed geometric families stand in for it. Swapping
              the faces later means changing three declarations in src/app/fonts.ts and the token
              aliases in src/design/tokens.css.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
