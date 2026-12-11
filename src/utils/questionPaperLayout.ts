import { OmrLanguage } from './omr';
import { BoardQuestion } from './questionPaper';

export interface QuestionColumnPage {
  pageIndex: number;
  leftColumn: BoardQuestion[];
  rightColumn: BoardQuestion[];
}

/**
 * Determines if 4 options of a question fit cleanly in a 2x2 grid inside a 306px board column.
 */
export function shouldUseTwoColumnOptions(
  options: [string, string, string, string],
  lang: OmrLanguage,
  optionImages?: [string | null, string | null, string | null, string | null]
): boolean {
  const maxLen = Math.max(...options.map((o) => o.trim().length));
  const hasAnyImg = Boolean(optionImages?.some((img) => Boolean(img)));
  if (hasAnyImg) {
    return lang === 'bn' ? maxLen <= 14 : maxLen <= 16;
  }
  return lang === 'bn' ? maxLen <= 20 : maxLen <= 23;
}

/**
 * Estimates wrapped line count for a string inside a column text measure.
 */
function estimateLines(text: string, charsPerLine: number): number {
  if (!text) return 0;
  const paragraphs = text.split('\n');
  let total = 0;
  for (const p of paragraphs) {
    total += Math.max(1, Math.ceil(p.trim().length / charsPerLine));
  }
  return total;
}

/**
 * Estimates vertical height (px) of a single BoardQuestion block in a 306px column.
 */
export function estimateQuestionHeightPx(
  q: BoardQuestion,
  lang: OmrLanguage
): number {
  const charsPerStemLine = lang === 'bn' ? 45 : 51;
  const charsPerStmtLine = lang === 'bn' ? 39 : 44;
  const charsPerOptLine = lang === 'bn' ? 39 : 44;
  const lineH = 16;

  let h = 0;

  if (q.stimulusPrompt) {
    h += estimateLines(q.stimulusPrompt, charsPerStemLine) * lineH + 3;
  }
  if (q.stimulusImage) {
    h += (q.stimulusImageHeight ?? 105) + 8;
  }
  if (q.stimulusBody) {
    h += estimateLines(q.stimulusBody, charsPerStemLine) * lineH + 5;
  }

  // Question number + stem
  h += estimateLines(`99. ${q.question}`, charsPerStemLine) * lineH + 3;

  // Roman numeral statements
  if (q.statements && q.statements.length > 0) {
    for (const st of q.statements) {
      h += estimateLines(st, charsPerStmtLine) * 15.5;
    }
    h += 3;
  }

  if (q.subQuestion) {
    h += estimateLines(q.subQuestion, charsPerStemLine) * lineH + 2;
  }

  // Options
  const optImages = q.optionImages;
  const hasAnyOptImg = Boolean(optImages?.some((img) => Boolean(img)));
  const optImgH = q.optionImageHeight ?? 44;

  if (shouldUseTwoColumnOptions(q.options, lang, optImages)) {
    if (!hasAnyOptImg) {
      h += 2 * 16 + 2;
    } else {
      for (let row = 0; row < 2; row++) {
        let maxRowH = 16;
        for (let col = 0; col < 2; col++) {
          const idx = row * 2 + col;
          const textH = q.options[idx].trim()
            ? estimateLines(q.options[idx], 16) * 15.5
            : 0;
          const imgH = optImages?.[idx] ? optImgH + 4 : 0;
          maxRowH = Math.max(maxRowH, textH + imgH);
        }
        h += maxRowH + 3;
      }
    }
  } else {
    for (let idx = 0; idx < 4; idx++) {
      const opt = q.options[idx];
      const textH = opt.trim() ? estimateLines(opt, charsPerOptLine) * 15.8 : 0;
      const imgH = optImages?.[idx] ? optImgH + 4 : 0;
      h += Math.max(16, textH + imgH);
    }
  }

  // Base spacing between questions
  h += 9;
  return h;
}

/**
 * Splits questions across A4 pages and left/right columns identically to printed SSC/HSC board sheets.
 * Full pages fill Left column then Right column; the final page balances Left and Right columns
 * evenly so both columns fill the page cleanly down to the footer.
 */
export function paginateQuestionsToBoardPages(
  questions: BoardQuestion[],
  lang: OmrLanguage
): QuestionColumnPage[] {
  if (questions.length === 0) {
    return [{ pageIndex: 0, leftColumn: [], rightColumn: [] }];
  }

  const PAGE_1_COL_MAX_H = 715;
  const PAGE_N_COL_MAX_H = 885;

  const heights = questions.map((q) => estimateQuestionHeightPx(q, lang));
  const pages: QuestionColumnPage[] = [];
  let idx = 0;
  let pageIndex = 0;

  while (idx < questions.length) {
    const colMaxH = pageIndex === 0 ? PAGE_1_COL_MAX_H : PAGE_N_COL_MAX_H;
    const remCount = questions.length - idx;
    const remTotalH = heights.slice(idx).reduce((sum, h) => sum + h, 0);

    // Check if all remaining questions fit cleanly on this final page in balanced 2 columns
    if (remTotalH <= colMaxH * 1.98) {
      let bestSplit = -1;
      let bestDiff = Infinity;

      let leftSum = 0;
      for (let split = 1; split <= remCount; split++) {
        leftSum += heights[idx + split - 1];
        const rightSum = remTotalH - leftSum;

        if (leftSum <= colMaxH && rightSum <= colMaxH) {
          const diff = Math.abs(leftSum - rightSum);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestSplit = split;
          }
        }
      }

      if (bestSplit !== -1) {
        pages.push({
          pageIndex,
          leftColumn: questions.slice(idx, idx + bestSplit),
          rightColumn: questions.slice(idx + bestSplit),
        });
        break;
      }
    }

    // Standard full-page greedy fill: Left column top-to-bottom, then Right column
    const leftColumn: BoardQuestion[] = [];
    const rightColumn: BoardQuestion[] = [];

    let leftH = 0;
    while (idx < questions.length) {
      const qH = heights[idx];
      if (leftColumn.length > 0 && leftH + qH > colMaxH) {
        break;
      }
      leftColumn.push(questions[idx]);
      leftH += qH;
      idx++;
    }

    let rightH = 0;
    while (idx < questions.length) {
      const qH = heights[idx];
      if (rightColumn.length > 0 && rightH + qH > colMaxH) {
        break;
      }
      rightColumn.push(questions[idx]);
      rightH += qH;
      idx++;
    }

    pages.push({ pageIndex, leftColumn, rightColumn });
    pageIndex++;
  }

  return pages;
}
