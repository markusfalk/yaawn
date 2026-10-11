/**
 * AI COMMENT: Extracts chapters from the enterprise-angular.epub and writes them
 * as markdown reference files for the yaawn-ddd-architecture skill.
 *
 * Usage: pnpm exec tsx .agents/skills/yaawn-ddd-architecture/scripts/extract-chapters.ts
 *
 * Requires: jsdom and adm-zip (already in project devDependencies)
 *
 * @author AI Assistant
 */

import AdmZip from 'adm-zip';
import { JSDOM } from 'jsdom';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const skillDir = join(scriptDir, '..');
const referencesDir = join(skillDir, 'references');
const epubPath = join(referencesDir, 'enterprise-angular.epub');

if (!existsSync(epubPath)) {
  console.error(`EPUB not found at: ${epubPath}`);
  process.exit(1);
}

interface ChapterMapping {
  epub: string;
  output: string;
  title: string;
  pages: string;
}

/**
 * AI COMMENT: Maps epub chapter files (chap01.xhtml, etc.) to reference markdown filenames.
 * Order matches the book's table of contents from the NCX.
 * @author AI Assistant
 */
const chapterMap: ChapterMapping[] = [
  {
    epub: 'chap01.xhtml',
    output: 'strategic-ddd.md',
    title: 'Strategic Domain-Driven Design',
    pages: '5–10',
  },
  {
    epub: 'chap02.xhtml',
    output: 'architectures-with-sheriff-and-standalone-components.md',
    title: 'Architectures with Sheriff and Standalone Components',
    pages: '11–17',
  },
  {
    epub: 'chap03.xhtml',
    output: 'build-performance-with-nx.md',
    title: 'Build Performance with Nx',
    pages: '18–26',
  },
  {
    epub: 'chap04.xhtml',
    output: 'nx-and-sheriff.md',
    title: 'Nx & Sheriff - Friends for Life',
    pages: '27–34',
  },
  {
    epub: 'chap05.xhtml',
    output: 'from-domains-to-micro-frontends.md',
    title: 'From Domains to Micro Frontends',
    pages: '35–42',
  },
  {
    epub: 'chap06.xhtml',
    output: 'module-federation-with-angular.md',
    title:
      'The Micro Frontend Revolution: Using Module Federation with Angular',
    pages: '43–52',
  },
  {
    epub: 'chap07.xhtml',
    output: 'dynamic-module-federation.md',
    title: 'Dynamic Module Federation',
    pages: '54–64',
  },
  {
    epub: 'chap08.xhtml',
    output: 'plugin-systems-with-module-federation.md',
    title: 'Plugin Systems with Module Federation',
    pages: '65–71',
  },
  {
    epub: 'chap09.xhtml',
    output: 'module-federation-with-nx-monorepos.md',
    title: 'Using Module Federation with Nx Monorepos and Angular',
    pages: '72–85',
  },
  {
    epub: 'chap10.xhtml',
    output: 'version-mismatches-in-module-federation.md',
    title: 'Dealing with Version Mismatches in Module Federation',
    pages: '86–96',
  },
  {
    epub: 'chap11.xhtml',
    output: 'multi-framework-micro-frontends.md',
    title:
      'Multi-Framework and -Version Micro Frontends with Module Federation',
    pages: '97–108',
  },
  {
    epub: 'chap12.xhtml',
    output: 'pitfalls-with-module-federation.md',
    title: 'Pitfalls with Module Federation and Angular',
    pages: '109–124',
  },
  {
    epub: 'chap13.xhtml',
    output: 'module-federation-with-standalone-components.md',
    title: "Module Federation with Angular's Standalone Components",
    pages: '125–134',
  },
  {
    epub: 'chap14.xhtml',
    output: 'native-federation-with-esbuild.md',
    title: 'From Module Federation to esbuild and Native Federation',
    pages: '135–144',
  },
  {
    epub: 'chap15.xhtml',
    output: 'ngrx-signal-store-flavors.md',
    title: 'The new NGRX Signal Store for Angular: 3 + n Flavors',
    pages: '145–158',
  },
  {
    epub: 'chap16.xhtml',
    output: 'ngrx-signal-store-custom-features.md',
    title:
      'Smarter, Not Harder: Simplifying your Application With NGRX Signal Store and Custom Features',
    pages: '160–169',
  },
  {
    epub: 'chap17.xhtml',
    output: 'ngrx-signal-store-deep-dive.md',
    title:
      'NGRX Signal Store Deep Dive: Flexible and Type-Safe Custom Extensions',
    pages: '170–179',
  },
  {
    epub: 'chap18.xhtml',
    output: 'ngrx-signal-store-and-architecture.md',
    title: 'The NGRX Signal Store and Your Architecture',
    pages: '180–184',
  },
  {
    epub: 'chap19.xhtml',
    output: 'nx-workspace-plugins.md',
    title: 'Bonus: Automate your Architecture with Nx Workspace Plugins',
    pages: '186–192',
  },
  {
    epub: 'chap20.xhtml',
    output: 'core-of-ddd.md',
    title: 'Bonus: The Core of Domain-Driven Design',
    pages: '193–199',
  },
];

/**
 * AI COMMENT: Converts an XHTML DOM to markdown. Handles headings, paragraphs,
 * lists, code blocks, inline code, bold, italic, links, and images.
 * @author AI Assistant
 */
function xhtmlToMarkdown(html: string): string {
  const dom = new JSDOM(html);
  const document = dom.window.document;
  const body = document.querySelector('body');
  if (!body) return '';

  return convertNode(body).trim();
}

function convertNode(node: Node): string {
  let result = '';

  for (const child of node.childNodes) {
    if (child.nodeType === 3) {
      // Text node
      result += child.textContent;
    } else if (child.nodeType === 1) {
      // Element node
      result += convertElement(child as Element);
    }
  }

  return result;
}

function convertElement(el: Element): string {
  const tag = el.tagName.toLowerCase();

  switch (tag) {
    case 'h1':
      return `\n# ${getTextContent(el)}\n\n`;
    case 'h2':
      return `\n## ${getTextContent(el)}\n\n`;
    case 'h3':
      return `\n### ${getTextContent(el)}\n\n`;
    case 'h4':
      return `\n#### ${getTextContent(el)}\n\n`;
    case 'h5':
      return `\n##### ${getTextContent(el)}\n\n`;
    case 'h6':
      return `\n###### ${getTextContent(el)}\n\n`;

    case 'p':
      return `\n${convertNode(el)}\n`;

    case 'strong':
    case 'b':
      return `**${convertNode(el)}**`;

    case 'em':
    case 'i':
      return `*${convertNode(el)}*`;

    case 'code': {
      const text = el.textContent ?? '';
      if (text.includes('\n')) {
        return `\n\`\`\`\n${text}\n\`\`\`\n`;
      }
      return `\`${text}\``;
    }

    case 'pre': {
      const codeEl = el.querySelector('code');
      const text = codeEl ? codeEl.textContent : el.textContent;
      return `\n\`\`\`\n${text}\n\`\`\`\n`;
    }

    case 'a': {
      const href = el.getAttribute('href') || '';
      const text = convertNode(el);
      return `[${text}](${href})`;
    }

    case 'img': {
      const alt = el.getAttribute('alt') || '';
      return `[image: ${alt}]`;
    }

    case 'figure':
    case 'figcaption':
    case 'div':
    case 'span':
    case 'section':
      return convertNode(el);

    case 'ul':
      return `\n${convertListItems(el, '-')}\n`;

    case 'ol':
      return `\n${convertListItems(el, '1.')}\n`;

    case 'li':
      return convertNode(el);

    case 'blockquote':
      return `\n> ${convertNode(el).trim()}\n`;

    case 'br':
      return '\n';

    case 'hr':
      return '\n---\n';

    case 'table':
      return convertTable(el);

    case 'script':
    case 'style':
    case 'link':
    case 'meta':
      return '';

    default:
      return convertNode(el);
  }
}

function getTextContent(el: Element): string {
  return convertNode(el).trim();
}

function convertListItems(el: Element, marker: string): string {
  const items = el.querySelectorAll(':scope > li');
  return Array.from(items)
    .map((li) => `${marker} ${convertNode(li).trim()}`)
    .join('\n');
}

function convertTable(tableEl: Element): string {
  const rows = tableEl.querySelectorAll('tr');
  if (rows.length === 0) return '';

  const result: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i].querySelectorAll('th, td');
    const row = Array.from(cells).map((c) => convertNode(c).trim());
    result.push(`| ${row.join(' | ')} |`);
    if (i === 0) {
      result.push(`| ${row.map(() => '---').join(' | ')} |`);
    }
  }
  return `\n${result.join('\n')}\n`;
}

// --- Main ---

console.log(`Reading epub: ${epubPath}`);
const zip = new AdmZip(epubPath);

let extracted = 0;
let skipped = 0;

for (const chapter of chapterMap) {
  const entry = zip.getEntry(`OEBPS/${chapter.epub}`);
  if (!entry) {
    console.warn(`  SKIP: ${chapter.epub} not found in epub`);
    skipped++;
    continue;
  }

  const xhtml = entry.getData().toString('utf-8');
  const markdown = xhtmlToMarkdown(xhtml);

  const header = [
    `# ${chapter.title}`,
    '',
    `> Source: *Angular Architectures* by Manfred Steyer — Pages ${chapter.pages}`,
    '',
  ].join('\n');

  const outputPath = join(referencesDir, chapter.output);
  writeFileSync(outputPath, `${header}\n${markdown}\n`, 'utf-8');
  console.log(
    `  OK: ${chapter.output} (${(markdown.length / 1024).toFixed(1)} KB)`,
  );
  extracted++;
}

console.log(`\nDone: ${extracted} chapters extracted, ${skipped} skipped.`);
