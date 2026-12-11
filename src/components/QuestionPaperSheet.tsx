import React from 'react';
import { FilePlus2, Pencil, Sparkles } from 'lucide-react';
import {
  OmrLanguage,
  OptionIndex,
  getOptionLetters,
  toLocalizedNumber,
} from '../utils/omr';
import { BoardQuestion, QuestionPaperMeta } from '../utils/questionPaper';
import {
  paginateQuestionsToBoardPages,
  shouldUseTwoColumnOptions,
} from '../utils/questionPaperLayout';

export type QuestionPaperLayoutMode = 'stack' | 'slide' | 'scroll';

interface QuestionPaperSheetProps {
  lang: OmrLanguage;
  meta: QuestionPaperMeta;
  questions: BoardQuestion[];
  subjectCode: (number | null)[];
  setCode: OptionIndex | null;
  correctAnswers?: Record<number, OptionIndex>;
  showAnswerMarks?: boolean;
  canEdit?: boolean;
  layoutMode?: QuestionPaperLayoutMode;
  activePageIndex?: number;
  onEditQuestion?: (questionNumber: number) => void;
  onEditHeader?: () => void;
  onOpenBulkImport: () => void;
  onLoadSamplePaper: () => void;
}

const ROMAN_LABELS = ['i.', 'ii.', 'iii.', 'iv.'];

export const QuestionPaperSheet: React.FC<QuestionPaperSheetProps> = ({
  lang,
  meta,
  questions,
  subjectCode,
  setCode,
  correctAnswers = {},
  showAnswerMarks = false,
  canEdit = false,
  layoutMode = 'stack',
  activePageIndex = 0,
  onEditQuestion,
  onEditHeader,
  onOpenBulkImport,
  onLoadSamplePaper,
}) => {
  const isBn = lang === 'bn';
  const letters = getOptionLetters(lang);
  const pages = paginateQuestionsToBoardPages(questions, lang);
  const safePageIndex = Math.max(0, Math.min(activePageIndex, pages.length - 1));

  const renderQuestionBlock = (q: BoardQuestion) => {
    const useTwoColOpts = shouldUseTwoColumnOptions(
      q.options,
      lang,
      q.optionImages
    );
    const correctIdx = showAnswerMarks ? correctAnswers[q.number] : undefined;

    return (
      <div
        key={q.number}
        className={`group relative text-[11.5px] leading-[1.45] text-[#111] rounded transition-colors ${
          canEdit ? 'hover:bg-pink-50/45' : ''
        }`}
      >
        {canEdit && onEditQuestion && (
          <button
            type="button"
            onClick={() => onEditQuestion(q.number)}
            title={`Edit Question ${q.number}`}
            className="no-print absolute -top-1 right-0 z-10 inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-heading-en font-semibold text-pink-800 bg-white/95 hover:bg-pink-50 border border-pink-200 rounded shadow-xs opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
          >
            <Pencil className="w-2.5 h-2.5" />
            Edit
          </button>
        )}
        {q.stimulusPrompt && (
          <p className="mb-[2px] text-[#111] font-medium">{q.stimulusPrompt}</p>
        )}
        {q.stimulusImage && (
          <div className="my-[4px] flex justify-center">
            <img
              src={q.stimulusImage}
              alt={`Stem figure for question ${q.number}`}
              style={{
                height: `${q.stimulusImageHeight ?? 105}px`,
                maxWidth: '100%',
              }}
              className="object-contain"
            />
          </div>
        )}
        {q.stimulusBody && (
          <p className="mb-[5px] text-[#111] text-justify leading-[1.42]">
            {q.stimulusBody}
          </p>
        )}

        {/* Question stem with aligned serial number */}
        <div className="flex items-start gap-[5px]">
          <span className="shrink-0 font-medium tabular-nums min-w-[20px]">
            {isBn ? `${toLocalizedNumber(q.number, 'bn')}।` : `${q.number}.`}
          </span>
          <div className="flex-1 min-w-0">
            <p className="leading-[1.42]">{q.question}</p>

            {/* Optional Roman numeral statements (i, ii, iii) */}
            {q.statements && q.statements.length > 0 && (
              <div className="mt-[3px] pl-[10px] space-y-[1.5px]">
                {q.statements.map((st, idx) => (
                  <div key={idx} className="flex items-start gap-[6px]">
                    <span className="italic font-serif text-[11.5px] shrink-0 min-w-[18px]">
                      {ROMAN_LABELS[idx] ?? `${idx + 1}.`}
                    </span>
                    <span className="flex-1 leading-[1.38]">{st}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Sub-question e.g. নিচের কোনটি ঠিক? */}
            {q.subQuestion && (
              <p className="mt-[2.5px] leading-[1.4]">{q.subQuestion}</p>
            )}

            {/* Options Grid (2x2 when concise, stacked when long) */}
            <div
              className={`mt-[3px] ${
                useTwoColOpts
                  ? 'grid grid-cols-2 gap-x-[8px] gap-y-[2px]'
                  : 'flex flex-col gap-[2px]'
              }`}
            >
              {q.options.map((optText, optIdx) => {
                const isCorrect = correctIdx === optIdx;
                const optImg = q.optionImages?.[optIdx] ?? null;
                return (
                  <div key={optIdx} className="relative flex items-start gap-[4px] min-w-0">
                    <span className="relative shrink-0 font-medium whitespace-nowrap">
                      ({letters[optIdx]})
                      {isCorrect && (
                        <span
                          aria-label="Correct Answer"
                          className="absolute inset-0 m-auto w-[14px] h-[14px] rounded-full bg-red-600/80 pointer-events-none"
                        />
                      )}
                    </span>
                    <div className="flex-1 min-w-0 flex flex-col items-start gap-[2px]">
                      {optText.trim() && (
                        <span className="leading-[1.38] break-words">{optText}</span>
                      )}
                      {optImg && (
                        <img
                          src={optImg}
                          alt={`Option ${letters[optIdx]} figure`}
                          style={{
                            height: `${q.optionImageHeight ?? 44}px`,
                            maxWidth: '100%',
                          }}
                          className="object-contain mt-[1px]"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderPages = () =>
    pages.map((page, pIdx) => {
      const isFirstPage = pIdx === 0;
      const hasNextPage = pIdx < pages.length - 1;

      return (
        <section
          key={pIdx}
          className={`question-print-container bg-white w-[720px] h-[1018px] shrink-0 relative select-none shadow-md border border-slate-300 flex flex-col px-[42px] pt-[30px] pb-[28px] text-[#111] ${
            isBn ? 'font-question-bn' : 'font-question-en'
          }`}
          style={{
            pageBreakAfter: hasNextPage ? 'always' : 'auto',
          }}
        >
            {isFirstPage ? (
              <div className={`group/header relative ${!isBn ? 'font-heading-en' : ''}`}>
                {canEdit && onEditHeader && (
                  <button
                    type="button"
                    onClick={onEditHeader}
                    title="Edit Paper Header & SSC Subject"
                    className="no-print absolute top-0 right-0 z-10 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-heading-en font-semibold text-pink-800 bg-white/95 hover:bg-pink-50 border border-pink-200 rounded shadow-xs opacity-75 sm:opacity-0 sm:group-hover/header:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                  >
                    <Pencil className="w-2.5 h-2.5" />
                    Edit Header
                  </button>
                )}
                {/* Top Meta Row: Left tag, Center code, Right paper/year */}
                <div className="flex items-baseline justify-between text-[11.5px] leading-none mb-[4px]">
                  <span className="w-[140px] text-left truncate">
                    {meta.topLeftTag}
                  </span>
                  <span className="text-center font-medium tabular-nums">
                    {isBn ? toLocalizedNumber(meta.centerCode, 'bn') : meta.centerCode}
                  </span>
                  <span className="w-[140px] text-right font-semibold text-[13px] tabular-nums">
                    {isBn ? toLocalizedNumber(meta.yearCode, 'bn') : meta.yearCode}
                  </span>
                </div>

                {/* Main Board Header + Subject/Set Box */}
                <div className="relative flex items-start justify-between pt-[2px] pb-[8px]">
                  {/* Left optional board title */}
                  <div className="w-[190px] pt-[28px] shrink-0">
                    {meta.boardTitle.trim() && (
                      <div className="text-[20px] font-extrabold text-[#b91c1c] leading-tight">
                        {meta.boardTitle}
                      </div>
                    )}
                  </div>

                  {/* Center Exam Metadata Stack */}
                  <div className="flex-1 text-center text-[12.5px] leading-[1.48] px-2">
                    <div className="font-bold text-[13.5px]">{meta.examLabel}</div>
                    <div className="font-bold text-[13.5px]">
                      {meta.subjectName}
                    </div>
                    {meta.syllabusLine.trim() && (
                      <div>{meta.syllabusLine}</div>
                    )}
                    {meta.paperLine.trim() && (
                      <div>{meta.paperLine}</div>
                    )}
                    <div>
                      {isBn ? `সময়—${meta.durationText}` : `Time—${meta.durationText}`}
                    </div>
                    <div>
                      {isBn
                        ? `পূর্ণমান—${toLocalizedNumber(meta.fullMarksText, 'bn')}`
                        : `Full marks—${meta.fullMarksText}`}
                    </div>
                  </div>

                  {/* Right Bordered Subject Code & Set Box */}
                  <div className="w-[210px] shrink-0 border-[1.4px] border-black px-[13px] py-[11px] mt-[2px]">
                    <div className="flex items-center justify-between mb-[9px]">
                      <span className="text-[11.5px] font-medium whitespace-nowrap">
                        {isBn ? 'বিষয় কোড :' : 'Subject Code :'}
                      </span>
                      <div className="flex border-[1.2px] border-black">
                        {[0, 1, 2].map((idx) => {
                          const digit = subjectCode[idx];
                          return (
                            <div
                              key={idx}
                              className={`w-[25px] h-[24px] flex items-center justify-center text-[13px] font-semibold tabular-nums ${
                                idx > 0 ? 'border-l-[1.2px] border-black' : ''
                              }`}
                            >
                              {digit !== null
                                ? isBn
                                  ? toLocalizedNumber(digit, 'bn')
                                  : String(digit)
                                : ''}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-medium pl-[24px] whitespace-nowrap">
                        {isBn ? 'সেট :' : 'Set :'}
                      </span>
                      <div className="w-[27px] h-[25px] border-[1.2px] border-black flex items-center justify-center text-[13.5px] font-bold mr-[24px]">
                        {setCode !== null ? letters[setCode] : ''}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Notice Rules + Warning Line */}
                <div className="border-t-[1.2px] border-b-[1.2px] border-black py-[4px] text-[11px] leading-[1.36] text-justify">
                  <span className="font-semibold">
                    {isBn ? 'বিশেষ দ্রষ্টব্য :' : 'Special Note :'}
                  </span>{' '}
                  {meta.specialNote}
                </div>

                <div className="text-center font-bold text-[11.5px] py-[6px]">
                  {isBn
                    ? 'প্রশ্নপত্রে কোনো প্রকার দাগ/চিহ্ন দেয়া যাবে না।'
                    : 'Do not put any mark or sign on the question paper.'}
                </div>
              </div>
            ) : (
              /* Subsequent Page Header */
              <div className={`flex items-center justify-between border-b border-black pb-[5px] mb-[12px] text-[11.5px] ${!isBn ? 'font-heading-en' : ''}`}>
                <span className="font-medium">{meta.subjectName}</span>
                <span className="font-bold">
                  {isBn
                    ? `পৃষ্ঠা — ${toLocalizedNumber(pIdx + 1, 'bn')}`
                    : `Page — ${pIdx + 1}`}
                </span>
                <span className="tabular-nums">
                  {setCode !== null
                    ? `${isBn ? 'সেট' : 'Set'}: ${letters[setCode]}`
                    : ''}
                </span>
              </div>
            )}

            {/* Empty State when no questions have been imported yet */}
            {questions.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center px-10 border border-dashed border-slate-300 rounded-md my-6 no-print">
                <p className="text-sm font-bold text-slate-800">
                  {canEdit
                    ? isBn
                      ? 'এখনো কোনো প্রশ্নপত্র তৈরি বা ইমপোর্ট করা হয়নি'
                      : 'No MCQ questions imported yet'
                    : isBn
                    ? 'এই পরীক্ষার জন্য কোনো প্রশ্নপত্র সংযুক্ত নেই'
                    : 'No question paper attached to this exam'}
                </p>
                <p className="text-xs text-slate-600 mt-1.5 max-w-md leading-relaxed">
                  {canEdit
                    ? isBn
                      ? 'একসাথে অনেকগুলো প্রশ্ন পেস্ট করে বোর্ড স্টাইলের প্রশ্নপত্র তৈরি করুন, অথবা ১৫টি প্রশ্নের নমুনা প্রশ্নপত্র লোড করে দেখুন।'
                      : 'Paste multiple MCQ questions at once to format an authentic Board-style question paper, or load a 15-question board sample.'
                    : isBn
                    ? 'আপনার উত্তরগুলো নির্ধারিত ওএমআর শীটে কালো কালির বৃত্ত ভরাট করে জমা দিন।'
                    : 'Please mark your answers directly on the OMR sheet.'}
                </p>
                {canEdit && (
                  <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
                    <button
                      type="button"
                      onClick={onOpenBulkImport}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-md cursor-pointer transition-colors"
                      style={{ backgroundColor: '#D11479' }}
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      Create / Edit Questions
                    </button>
                    <button
                      type="button"
                      onClick={onLoadSamplePaper}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-pink-700" />
                      Load Board Sample Paper
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* Two-Column Board Question Grid filling full page height */
              <div className="flex-1 grid grid-cols-2 gap-[24px] overflow-hidden pt-[2px] pb-[4px]">
                <div
                  className={`min-w-0 h-full flex flex-col ${
                    page.leftColumn.length >= 5
                      ? 'justify-between gap-[6px]'
                      : 'justify-start gap-[14px]'
                  }`}
                >
                  {page.leftColumn.map((q) => renderQuestionBlock(q))}
                </div>
                <div
                  className={`min-w-0 h-full flex flex-col ${
                    page.rightColumn.length >= 5
                      ? 'justify-between gap-[6px]'
                      : 'justify-start gap-[14px]'
                  }`}
                >
                  {page.rightColumn.map((q) => renderQuestionBlock(q))}
                </div>
              </div>
            )}

            {/* Bottom Page Footer */}
            {questions.length > 0 && (
              <div className={`pt-[4px] flex items-center justify-end text-[11.5px] font-medium ${!isBn ? 'italic' : ''}`}>
                {hasNextPage ? (
                  <span>{isBn ? '[পর পৃষ্ঠা দ্রষ্টব্য' : '[Please turn over'}</span>
                ) : (
                  <span className="text-slate-600">
                    {isBn ? '[সমাপ্ত]' : '[End]'}
                  </span>
                )}
              </div>
            )}
          </section>
      );
    });

  if (layoutMode === 'slide') {
    return (
      <div className="question-print-viewport w-[720px] h-[1018px] overflow-hidden shadow-md border border-slate-300 bg-white">
        <div
          className="question-slide-track flex transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
          style={{
            transform: `translate3d(-${safePageIndex * 720}px, 0, 0)`,
          }}
        >
          {renderPages()}
        </div>
      </div>
    );
  }

  if (layoutMode === 'scroll') {
    return (
      <div className="question-print-viewport question-scroll-pane w-[720px] h-[1018px] overflow-y-auto overflow-x-hidden shadow-md border border-slate-300 bg-slate-100/70">
        <div className="flex flex-col items-center gap-4">{renderPages()}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-6">{renderPages()}</div>
  );
};
