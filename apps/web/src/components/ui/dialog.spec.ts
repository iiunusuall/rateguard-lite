import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Dialog } from './dialog';

describe('Dialog close labels', () => {
  it('uses the translated close controls', () => {
    const html = renderToStaticMarkup(
      createElement(
        Dialog,
        {
          open: true,
          onOpenChange: () => undefined,
          title: 'لغو دعوت',
          closeLabel: 'بستن',
          backdropLabel: 'بستن پنجره',
        },
        'body',
      ),
    );
    expect(html).toContain('aria-label="بستن"');
    expect(html).toContain('aria-label="بستن پنجره"');
    expect(html).not.toContain('aria-label="Close"');
  });
});
