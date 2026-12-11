import React from 'react';
import {
  AppMode,
  EvaluationResult,
  OmrLanguage,
  OmrMetadataState,
  OptionIndex,
  getOptionLetters,
  toLocalizedNumber,
} from '../utils/omr';

interface OmrSheetProps {
  lang: OmrLanguage;
  mode: AppMode;
  answers: Record<number, OptionIndex>;
  correctAnswers?: Record<number, OptionIndex>;
  metadata: OmrMetadataState;
  evaluation?: EvaluationResult | null;
  prepLocked?: boolean;
  onToggleQuestionBubble: (questionNo: number, option: OptionIndex) => void;
  onUpdateRollDigit: (colIndex: number, digit: number | null) => void;
  onUpdateRegDigit: (colIndex: number, digit: number | null) => void;
  onUpdateSubjectDigit: (colIndex: number, digit: number | null) => void;
  onUpdateSetCode: (opt: OptionIndex | null) => void;
  onUpdateYearTail: (idx: 0 | 1, val: string) => void;
  onUpdateInvigilatorSign: (val: string) => void;
}

const PINK_BORDER = '#D26B9F';
const PINK_STRIPE = '#FCE4F0';
const MAGENTA_PRIMARY = '#D11479';

export const BIG_CIRCLE_FILL_MS = 1395; // 10.74 mm² -> 1.395 s
export const SMALL_CIRCLE_FILL_MS = 1078; // 8.28 mm² -> 1.078 s

const PenMarkedOverlay: React.FC<{ durationMs: number }> = ({ durationMs }) => (
  <span
    style={{ '--pen-duration': `${durationMs}ms` } as React.CSSProperties}
    className="pointer-events-none"
  >
    <span className="absolute inset-0 rounded-full overflow-hidden pointer-events-none">
      <span
        className="animate-pen-seal absolute inset-0 rounded-full"
        style={{
          background:
            'radial-gradient(circle at 35% 32%, #2c2c32 0%, #151518 65%, #09090b 100%)',
          boxShadow: 'inset 0 0 2px rgba(0,0,0,0.9)',
        }}
      />
      <svg viewBox="0 0 24 24" className="absolute inset-0 w-full h-full" aria-hidden="true">
        <path
          d="M12 4.2 C16.5 4.2 19.8 7.5 19.8 12 C19.8 16.5 16.5 19.8 12 19.8 C7.5 19.8 4.2 16.5 4.2 12 C4.2 8 7.6 5 12 5.4 C15.4 5.7 17.6 8.5 17.3 12 C17 15.3 14.5 17.4 11.7 17.1 C8.7 16.8 6.7 14.4 7 11.7 C7.3 9 9.6 7.3 12.1 7.7 C14.1 8 15.3 9.7 14.9 11.7 C14.5 13.5 12.6 14.5 11 13.8 C9.8 13.2 9.5 11.5 10.6 10.7 C11.5 10.1 12.8 10.8 12.2 12.1"
          fill="none"
          stroke="#141418"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={100}
          className="animate-pen-spiral"
        />
      </svg>
    </span>
    <svg
      viewBox="0 0 24 24"
      className="animate-pen-nib no-print absolute -top-[11px] -right-[9px] w-[15px] h-[15px] pointer-events-none z-20 drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]"
      aria-hidden="true"
    >
      <path
        d="M18.5 2.5 L21.5 5.5 L9.5 17.5 L6.5 14.5 Z"
        fill="#1e293b"
        stroke="#0f172a"
        strokeWidth="0.8"
      />
      <path
        d="M6.5 14.5 L9.5 17.5 L4.2 19.8 Z"
        fill="#cbd5e1"
        stroke="#334155"
        strokeWidth="0.7"
      />
      <circle cx="4" cy="20" r="1.1" fill="#09090b" />
    </svg>
  </span>
);

export const OmrSheet: React.FC<OmrSheetProps> = ({
  lang,
  mode,
  answers,
  correctAnswers = {},
  metadata,
  evaluation,
  prepLocked = false,
  onToggleQuestionBubble,
  onUpdateRollDigit,
  onUpdateRegDigit,
  onUpdateSubjectDigit,
  onUpdateSetCode,
  onUpdateYearTail,
  onUpdateInvigilatorSign,
}) => {
  const isBn = lang === 'bn';
  const letters = getOptionLetters(lang);
  const isReadOnly = mode === 'result';
  const isQuestionBubbleLocked = isReadOnly || prepLocked;

  const timingMarks = Array.from({ length: 42 }, (_, i) => i);

  const renderQuestionColumn = (startQ: number, endQ: number) => {
    const rows = Array.from({ length: endQ - startQ + 1 }, (_, i) => startQ + i);

    return (
      <div
        className="flex flex-col select-none"
        style={{
          border: `1.2px solid ${PINK_BORDER}`,
          width: '142px',
        }}
      >
        {/* Table Header */}
        <div
          className="flex items-center bg-white"
          style={{
            borderBottom: `1.2px solid ${PINK_BORDER}`,
            height: '30px',
          }}
        >
          <div
            className="flex flex-col items-center justify-center text-[7.5px] leading-[1.05] font-bold text-neutral-900 h-full"
            style={{
              width: '30px',
              borderRight: `1.2px solid ${PINK_BORDER}`,
            }}
          >
            <span>{isBn ? 'প্রশ্ন' : 'Q.'}</span>
            <span>{isBn ? 'নম্বর' : 'No.'}</span>
          </div>
          <div className="flex-1 flex items-center justify-center text-[11px] font-bold text-neutral-900">
            {isBn ? 'উত্তর' : 'Answer'}
          </div>
        </div>

        {/* Question Rows: 25 * 31.8px = 795px -> total 825px filling full A4 height */}
        {rows.map((qNo, idx) => {
          const isPinkRow = idx % 2 === 0;
          const studentChoice = answers[qNo] ?? null;
          const keyChoice = correctAnswers[qNo];
          const isActiveInKey = keyChoice !== undefined;

          return (
            <div
              key={qNo}
              className="flex items-center"
              style={{
                height: '31.8px',
                borderBottom: idx < rows.length - 1 ? '0.7px solid #F0B6D4' : 'none',
              }}
            >
              {/* Question Number Cell */}
              <div
                className="flex items-center justify-end pr-1.5 text-[10.5px] font-bold text-neutral-900 bg-white h-full tabular-nums"
                style={{
                  width: '30px',
                  borderRight: `1.2px solid ${PINK_BORDER}`,
                }}
              >
                {toLocalizedNumber(qNo, lang)}
              </div>

              {/* 4 Bubbles Cell */}
              <div
                className="flex-1 flex items-center justify-evenly h-full px-1 relative"
                style={{
                  backgroundColor: isPinkRow ? PINK_STRIPE : '#FFFFFF',
                }}
              >
                {([0, 1, 2, 3] as OptionIndex[]).map((optIdx) => {
                  const isFilled = studentChoice === optIdx;
                  const isRowAnsweredLocked = mode === 'student' && studentChoice !== null;
                  const isBubbleDisabled = isQuestionBubbleLocked || isRowAnsweredLocked;
                  const isCorrectOption = isActiveInKey && keyChoice === optIdx;
                  const isWrongFill = mode === 'result' && isFilled && isActiveInKey && !isCorrectOption;
                  const isCorrectFill = mode === 'result' && isFilled && isCorrectOption;
                  const isMissedCorrect = mode === 'result' && !isFilled && isCorrectOption;

                  let ringStyle = '';
                  if (isCorrectFill) {
                    ringStyle = 'ring-2 ring-emerald-600 ring-offset-1';
                  } else if (isWrongFill) {
                    ringStyle = 'ring-2 ring-red-600 ring-offset-1';
                  } else if (isMissedCorrect) {
                    ringStyle = 'ring-2 ring-emerald-600 bg-emerald-100';
                  }

                  return (
                    <button
                      key={optIdx}
                      type="button"
                      disabled={isBubbleDisabled}
                      onClick={() => onToggleQuestionBubble(qNo, optIdx)}
                      title={
                        prepLocked
                          ? isBn
                            ? 'প্রথমে ২ মিনিটে রোল, রেজিস্ট্রেশন ও বিষয় কোড পূরণ করুন'
                            : 'Complete Roll, Reg & Subject Code during prep time first'
                          : isRowAnsweredLocked
                          ? isBn
                            ? 'ভরাটকৃত উত্তর পরিবর্তন করা যাবে না'
                            : 'Locked — ballpoint answer cannot be changed once filled'
                          : mode === 'setter'
                          ? isBn
                            ? `প্রশ্ন ${toLocalizedNumber(qNo, lang)} - উত্তর ${letters[optIdx]} নির্ধারণ করুন`
                            : `Q${qNo} - Set right answer ${letters[optIdx]}`
                          : isBn
                          ? `প্রশ্ন ${toLocalizedNumber(qNo, lang)} - ${letters[optIdx]} (১.৩৯৫ সে.)`
                          : `Q${qNo} - Option ${letters[optIdx]} (1.395s)`
                      }
                      aria-label={`Question ${qNo} option ${letters[optIdx]}`}
                      aria-pressed={isFilled}
                      className={`relative w-[12px] h-[12px] rounded-full flex items-center justify-center text-[6.8px] font-bold transition-transform duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-600 ${
                        isReadOnly
                          ? 'cursor-default'
                          : prepLocked
                          ? 'cursor-not-allowed opacity-55'
                          : isRowAnsweredLocked
                          ? 'cursor-not-allowed'
                          : 'cursor-pointer hover:scale-115 active:scale-90'
                      } ${ringStyle}`}
                      style={{
                        border: isFilled
                          ? '1px solid #141414'
                          : isMissedCorrect
                          ? '1.3px solid #059669'
                          : `0.9px solid ${PINK_BORDER}`,
                        backgroundColor: isMissedCorrect ? '#d1fae5' : '#FFFFFF',
                        color: isMissedCorrect ? '#065f46' : '#C24687',
                      }}
                    >
                      <span className={isFilled ? 'opacity-15 relative z-10 text-neutral-700' : 'opacity-100'}>
                        {letters[optIdx]}
                      </span>
                      {isFilled && <PenMarkedOverlay durationMs={BIG_CIRCLE_FILL_MS} />}
                    </button>
                  );
                })}

                {/* Result tiny status glyph on the right edge of evaluated rows */}
                {mode === 'result' && isActiveInKey && (
                  <span
                    className={`absolute -right-[11px] text-[9px] font-bold leading-none ${
                      studentChoice === keyChoice
                        ? 'text-emerald-600'
                        : studentChoice === null
                        ? 'text-amber-600'
                        : 'text-red-600'
                    }`}
                    title={
                      studentChoice === keyChoice
                        ? isBn
                          ? 'সঠিক'
                          : 'Correct'
                        : studentChoice === null
                        ? isBn
                          ? 'উত্তর দেয়া হয়নি'
                          : 'Unanswered'
                        : isBn
                        ? 'ভুল'
                        : 'Wrong'
                    }
                  >
                    {studentChoice === keyChoice ? '✓' : studentChoice === null ? '•' : '✗'}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderDigitGrid = (
    title: string,
    cols: number,
    values: (number | null)[],
    onToggle: (colIdx: number, digit: number | null) => void,
    maxDigitPerCol?: (colIdx: number) => number
  ) => {
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const colWidth = 22;

    return (
      <div className="flex flex-col select-none" style={{ width: `${cols * colWidth}px` }}>
        {/* Header + Input Boxes (directly joined to bubble columns below with zero gap) */}
        <div
          style={{
            width: `${cols * colWidth}px`,
            height: '44px',
            border: `1.2px solid ${PINK_BORDER}`,
          }}
        >
          <div
            className={`text-center ${isBn ? 'text-[10px]' : 'text-[9.5px]'} font-bold text-neutral-900 flex items-center justify-center bg-white tracking-tight`}
            style={{
              height: '21px',
              borderBottom: `1.2px solid ${PINK_BORDER}`,
            }}
          >
            {title}
          </div>
          <div className="flex bg-white" style={{ height: '21px' }}>
            {Array.from({ length: cols }, (_, colIdx) => {
              const val = values[colIdx];
              return (
                <div
                  key={colIdx}
                  className="flex-1 flex items-center justify-center text-[11px] font-bold text-neutral-900 tabular-nums"
                  style={{
                    height: '21px',
                    borderRight: colIdx < cols - 1 ? `1px solid ${PINK_BORDER}` : 'none',
                  }}
                >
                  {val !== null ? toLocalizedNumber(val, lang) : ''}
                </div>
              );
            })}
          </div>
        </div>

        {/* Bubble Grid attached flush to the bottom of the empty boxes */}
        <div className="flex" style={{ width: `${cols * colWidth}px` }}>
          {Array.from({ length: cols }, (_, colIdx) => {
            const maxD = maxDigitPerCol ? maxDigitPerCol(colIdx) : 9;
            const isPinkCol = colIdx % 2 === 0;
            const selectedDigit = values[colIdx];
            const isFullHeight = maxD === 9;

            return (
              <div
                key={colIdx}
                className="flex flex-col items-center py-[7px] gap-[9.4px]"
                style={{
                  width: `${colWidth}px`,
                  height: isFullHeight ? '204px' : 'fit-content',
                  backgroundColor: isPinkCol ? PINK_STRIPE : '#FFFFFF',
                  borderLeft: colIdx === 0 ? `1.2px solid ${PINK_BORDER}` : `1px solid ${PINK_BORDER}`,
                  borderRight: colIdx === cols - 1 ? `1.2px solid ${PINK_BORDER}` : 'none',
                  borderTop: 'none',
                  borderBottom: `1.2px solid ${PINK_BORDER}`,
                }}
              >
                {digits
                  .filter((d) => d <= maxD)
                  .map((digit) => {
                    const isFilled = selectedDigit === digit;
                    return (
                      <button
                        key={digit}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => onToggle(colIdx, isFilled ? null : digit)}
                        aria-label={`${title} column ${colIdx + 1} digit ${digit}`}
                        aria-pressed={isFilled}
                        className={`relative w-[10.5px] h-[10.5px] rounded-full flex items-center justify-center text-[6.2px] font-bold transition-transform duration-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-pink-600 ${
                          isReadOnly ? 'cursor-default' : 'cursor-pointer hover:scale-115 active:scale-90'
                        }`}
                        style={{
                          border: isFilled ? '1px solid #141414' : `0.9px solid ${PINK_BORDER}`,
                          backgroundColor: '#FFFFFF',
                          color: '#C24687',
                        }}
                      >
                        <span className={isFilled ? 'opacity-15 relative z-10 text-neutral-700' : 'opacity-100'}>
                          {toLocalizedNumber(digit, lang)}
                        </span>
                        {isFilled && <PenMarkedOverlay durationMs={SMALL_CIRCLE_FILL_MS} />}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className={`omr-print-container ${isBn ? 'font-question-bn' : ''} bg-white relative mx-auto shadow-[0_6px_32px_rgba(15,23,42,0.14)] border border-neutral-200 select-none flex flex-col justify-between`}
      style={{
        width: '720px',
        height: '1018px',
        padding: '20px 28px 18px 28px',
      }}
    >
      {/* Top Section */}
      <div>
        {/* Top Corner Alignment Marks & Header */}
        <div className="flex items-start justify-between mb-1">
          <div className="w-[15px] h-[15px] bg-neutral-800 shrink-0 mt-1" />

          {/* Official Board Header */}
          <div className="flex-1 flex flex-col items-center text-center -mt-0.5">
            <h1 className={`${isBn ? 'text-[19.5px]' : 'text-[16.5px]'} font-extrabold text-neutral-900 tracking-tight leading-tight`}>
              {isBn
                ? 'মাধ্যমিক ও উচ্চমাধ্যমিক শিক্ষাবোর্ড'
                : 'BOARD OF INTERMEDIATE AND SECONDARY EDUCATION'}
            </h1>

            <div className="flex items-center justify-center gap-1.5 mt-1">
              <span className={`${isBn ? 'text-[12.5px]' : 'text-[11.5px]'} font-bold text-neutral-900`}>
                {isBn ? 'এস.এস.সি./এইচ.এস.সি. পরীক্ষা-' : 'S.S.C. / H.S.C. EXAMINATION -'}
              </span>
              <div className="flex border border-neutral-800 bg-white">
                <div className="w-[18px] h-[18px] flex items-center justify-center text-[11px] font-bold border-r border-neutral-800">
                  {isBn ? '২' : '2'}
                </div>
                <div className="w-[18px] h-[18px] flex items-center justify-center text-[11px] font-bold border-r border-neutral-800">
                  {isBn ? '০' : '0'}
                </div>
                <input
                  type="text"
                  maxLength={1}
                  disabled={isReadOnly}
                  value={metadata.yearTail[0] ? toLocalizedNumber(metadata.yearTail[0], lang) : ''}
                  onChange={(e) => onUpdateYearTail(0, e.target.value)}
                  aria-label="Exam year third digit"
                  className="w-[18px] h-[18px] text-center text-[11px] font-bold border-r border-neutral-800 focus:outline-none focus:bg-pink-50 bg-transparent"
                />
                <input
                  type="text"
                  maxLength={1}
                  disabled={isReadOnly}
                  value={metadata.yearTail[1] ? toLocalizedNumber(metadata.yearTail[1], lang) : ''}
                  onChange={(e) => onUpdateYearTail(1, e.target.value)}
                  aria-label="Exam year fourth digit"
                  className="w-[18px] h-[18px] text-center text-[11px] font-bold focus:outline-none focus:bg-pink-50 bg-transparent"
                />
              </div>
            </div>

            <div className={`${isBn ? 'text-[13.5px]' : 'text-[12.5px]'} font-bold text-neutral-900 mt-1`}>
              {isBn ? 'নৈর্ব্যক্তিক অভীক্ষার উত্তরপত্র' : 'OBJECTIVE (MCQ) ANSWER SHEET'}
            </div>
          </div>

          <div className="w-[15px] h-[15px] bg-neutral-800 shrink-0 mt-1" />
        </div>

        {/* Magenta Warning Banner + Black Ink Instruction Box aligned flush with Columns 1..3 */}
        <div className="ml-[28px] mr-0 mt-1.5 mb-2.5">
          <div
            className={`text-white text-center ${isBn ? 'text-[10px]' : 'text-[9.5px]'} font-bold py-[4px] px-2 tracking-tight`}
            style={{ backgroundColor: MAGENTA_PRIMARY }}
          >
            {isBn
              ? 'উত্তরপত্রে নির্ধারিত স্থান ব্যতীত কোনো অবাঞ্ছিত দাগ দেয়া বা কোনো কিছু লেখা যাবে না'
              : 'DO NOT MAKE ANY STRAY MARKS OR WRITE ANYTHING OUTSIDE THE DESIGNATED SPACES'}
          </div>
          <div
            className={`text-neutral-900 text-center ${isBn ? 'text-[11.5px]' : 'text-[10.5px]'} font-bold py-[3.5px] px-2 bg-white`}
            style={{
              border: '1px solid #374151',
              borderTop: 'none',
            }}
          >
            {isBn
              ? 'অবশ্যই কালো কালির বল-পয়েন্ট কলম দিয়ে বৃত্ত ভরাট করতে হবে'
              : 'MUST FILL IN THE CIRCLES COMPLETELY WITH A BLACK BALL-POINT PEN'}
          </div>
        </div>
      </div>

      {/* Main Sheet Body with Left Timing Marks (825px tall) */}
      <div className="flex items-stretch">
        {/* Left OMR Scanner Timing Bars */}
        <div className="flex flex-col justify-between py-1 pr-3 shrink-0" style={{ width: '28px' }}>
          {timingMarks.map((m) => (
            <div key={m} className="w-[15px] h-[4.5px] bg-neutral-800" />
          ))}
        </div>

        {/* 3 Main Columns Area (636px total) */}
        <div className="flex-1 flex gap-[14px]">
          {/* Column 1: Questions 1 - 25 (142px) */}
          <div className="shrink-0">{renderQuestionColumn(1, 25)}</div>

          {/* Column 2: Questions 26 - 50 (142px) */}
          <div className="shrink-0">{renderQuestionColumn(26, 50)}</div>

          {/* Column 3: Right Metadata, Set Code, Marks, Invigilator, Reg, Subject, Rules (324px) */}
          <div className="flex-1 flex flex-col justify-between min-w-0">
            {/* Upper Block: exact 248px height aligned across Roll, Set/Marks, Invigilator */}
            <div className="flex items-start gap-[14px]">
              {/* Roll Number (6 cols * 22px = 132px, height 248px) */}
              {renderDigitGrid(
                isBn ? 'রোল নম্বর' : 'Roll Number',
                6,
                metadata.roll,
                onUpdateRollDigit
              )}

              {/* Middle Stack: Set Code (131px) + 12px gap + Marks Obtained (105px) = 248px */}
              <div className="flex flex-col items-center gap-[12px]">
                {/* Set Code (attached flush with zero gap) */}
                <div className="flex flex-col items-center select-none" style={{ width: '62px' }}>
                  <div
                    className={`w-full text-center ${isBn ? 'text-[10px]' : 'text-[9.5px]'} font-bold text-neutral-900 flex items-center justify-center bg-white`}
                    style={{
                      height: '21px',
                      border: `1.2px solid ${PINK_BORDER}`,
                    }}
                  >
                    {isBn ? 'সেট কোড' : 'Set Code'}
                  </div>
                  <div
                    className="flex items-center justify-center text-[11px] font-bold text-neutral-900 bg-white"
                    style={{
                      width: '22px',
                      height: '21px',
                      borderLeft: `1.2px solid ${PINK_BORDER}`,
                      borderRight: `1.2px solid ${PINK_BORDER}`,
                      borderBottom: `1.2px solid ${PINK_BORDER}`,
                      borderTop: 'none',
                    }}
                  >
                    {metadata.setCode !== null ? letters[metadata.setCode] : ''}
                  </div>
                  <div
                    className="flex flex-col items-center py-[7px] gap-[10.3px]"
                    style={{
                      width: '22px',
                      height: '87px',
                      backgroundColor: PINK_STRIPE,
                      borderLeft: `1.2px solid ${PINK_BORDER}`,
                      borderRight: `1.2px solid ${PINK_BORDER}`,
                      borderBottom: `1.2px solid ${PINK_BORDER}`,
                      borderTop: 'none',
                    }}
                  >
                    {([0, 1, 2, 3] as OptionIndex[]).map((optIdx) => {
                      const isFilled = metadata.setCode === optIdx;
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          disabled={isQuestionBubbleLocked}
                          onClick={() => onUpdateSetCode(isFilled ? null : optIdx)}
                          aria-label={`Set code ${letters[optIdx]}`}
                          aria-pressed={isFilled}
                          className={`relative w-[10.5px] h-[10.5px] rounded-full flex items-center justify-center text-[6.2px] font-bold transition-transform duration-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-pink-600 ${
                            isReadOnly
                              ? 'cursor-default'
                              : prepLocked
                              ? 'cursor-not-allowed opacity-55'
                              : 'cursor-pointer hover:scale-115 active:scale-90'
                          }`}
                          style={{
                            border: isFilled ? '1px solid #141414' : `0.9px solid ${PINK_BORDER}`,
                            backgroundColor: '#FFFFFF',
                            color: '#C24687',
                          }}
                        >
                          <span className={isFilled ? 'opacity-15 relative z-10 text-neutral-700' : 'opacity-100'}>
                            {letters[optIdx]}
                          </span>
                          {isFilled && <PenMarkedOverlay durationMs={SMALL_CIRCLE_FILL_MS} />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Marks Obtained (105px height -> 131 + 12 + 105 = 248px) */}
                <div
                  className="flex bg-white relative"
                  style={{
                    width: '62px',
                    height: '105px',
                    border: `1.2px solid ${PINK_BORDER}`,
                  }}
                >
                  <div
                    className="flex-1 flex flex-col items-center justify-center px-1 text-center"
                    style={{ borderRight: `1px solid ${PINK_BORDER}` }}
                  >
                    {mode === 'result' && evaluation ? (
                      <div className="flex flex-col items-center tabular-nums">
                        {evaluation.isExpelled && (
                          <span className="text-[7px] font-extrabold text-red-700 uppercase tracking-tight mb-0.5 leading-none">
                            {isBn ? 'বহিষ্কৃত' : 'EXP'}
                          </span>
                        )}
                        <span className="text-[13px] font-extrabold text-red-700 leading-tight">
                          {toLocalizedNumber(evaluation.netScore, lang)}
                        </span>
                        <span className="w-6 h-[1px] bg-red-600 my-0.5" />
                        <span className="text-[10px] font-bold text-red-700 leading-tight">
                          {toLocalizedNumber(evaluation.totalActive, lang)}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <div className="w-[18px] flex items-center justify-center shrink-0">
                    <span
                      className={`${isBn ? 'text-[9.5px]' : 'text-[8.5px]'} font-bold text-neutral-900 whitespace-nowrap`}
                      style={{ transform: 'rotate(-90deg)' }}
                    >
                      {isBn ? 'প্রাপ্ত নম্বর' : 'Marks Obtained'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Invigilator Signature Box (102px wide, 248px tall, divided with vertical line like Marks Obtained) */}
              <div
                className="flex bg-white relative flex-1"
                style={{
                  height: '248px',
                  border: `1.2px solid ${PINK_BORDER}`,
                }}
              >
                <div
                  className="flex-1 flex items-center justify-center p-1"
                  style={{ borderRight: `1px solid ${PINK_BORDER}` }}
                >
                  <textarea
                    disabled={isReadOnly}
                    value={metadata.invigilatorSign}
                    onChange={(e) => onUpdateInvigilatorSign(e.target.value)}
                    aria-label="Invigilator signature and date"
                    className="w-full h-full resize-none text-[9px] text-neutral-700 text-center bg-transparent focus:outline-none"
                    style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                  />
                </div>
                <div className="w-[20px] flex items-center justify-center shrink-0">
                  <span
                    className={`${isBn ? 'text-[9.5px]' : 'text-[8.5px]'} font-bold text-neutral-900 whitespace-nowrap`}
                    style={{ transform: 'rotate(-90deg)' }}
                  >
                    {isBn ? 'কক্ষ প্রত্যবেক্ষকের স্বাক্ষর ও তারিখ' : "Invigilator's Signature & Date"}
                  </span>
                </div>
              </div>
            </div>

            {/* Middle Block: Registration Number (220px) + Subject Code (66px) flush left & right */}
            <div className="flex items-start justify-between">
              {renderDigitGrid(
                isBn ? 'রেজিস্ট্রেশন নম্বর' : 'Registration Number',
                10,
                metadata.registration,
                onUpdateRegDigit
              )}

              {renderDigitGrid(
                isBn ? 'বিষয় কোড' : 'Subject Code',
                3,
                metadata.subjectCode,
                onUpdateSubjectDigit,
                (colIdx) => (colIdx === 0 ? 3 : 9)
              )}
            </div>

            {/* Lower Block: Instructions & Rules filling down cleanly */}
            <div className="flex flex-col items-center justify-end text-neutral-900 relative pb-1">
              <div
                className="text-[10px] font-bold text-center"
                style={{ color: MAGENTA_PRIMARY }}
              >
                {isBn
                  ? '(বি.দ্র. কোনো প্রকার সীলমোহর দেয়া নিষেধ)'
                  : '(N.B. No kind of seal or stamp is permitted on this sheet)'}
              </div>

              <div
                className="text-white text-[10.5px] font-bold px-4 py-[3px] mt-2 tracking-wide"
                style={{ backgroundColor: MAGENTA_PRIMARY }}
              >
                {isBn ? 'নিয়মাবলি:' : 'INSTRUCTIONS:'}
              </div>

              <div className="w-full text-[9.5px] leading-[1.6] mt-3 space-y-[8px] text-neutral-900 font-medium pl-1 pr-1">
                <p>
                  {isBn
                    ? '১। বৃত্তাকার ঘরগুলো এমনভাবে ভরাট করতে হবে যাতে ভিতরের লেখাটি দেখা না যায়।'
                    : '1. Fill each circle completely so that the letter or digit inside is no longer visible.'}
                </p>

                {/* Correct vs Wrong Method Illustration */}
                <div className="flex items-center gap-5 pl-2 py-[3px]">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold">{isBn ? 'সঠিক পদ্ধতি' : 'Correct Method'}</span>
                    <span className="inline-block w-[12px] h-[12px] rounded-full bg-neutral-900 border border-neutral-900" />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="font-bold">{isBn ? 'ভুল পদ্ধতি' : 'Wrong Method'}</span>
                    <span className="inline-flex items-center justify-center w-[12px] h-[12px] rounded-full border border-neutral-700">
                      <span className="w-[3.8px] h-[3.8px] rounded-full bg-neutral-800" />
                    </span>
                    <span className="inline-flex items-center justify-center w-[12px] h-[12px] rounded-full border border-neutral-700 text-[7.5px] font-bold leading-none">
                      ♥
                    </span>
                    <span className="inline-flex items-center justify-center w-[12px] h-[12px] rounded-full border border-neutral-700 text-[8.5px] font-bold leading-none">
                      ✓
                    </span>
                    <span className="inline-flex items-center justify-center w-[12px] h-[12px] rounded-full border border-neutral-700 text-[8.5px] font-bold leading-none">
                      ✕
                    </span>
                  </div>
                </div>

                <p>
                  {isBn
                    ? '২। বৃত্তাকার ঘরগুলো অবশ্যই কালো কালির বল-পয়েন্ট কলম দিয়ে ভরাট করতে হবে।'
                    : '2. Circles must be filled strictly with a black ink ball-point pen.'}
                </p>
                <p>
                  {isBn
                    ? '৩। উত্তরপত্রে কোনো অবাঞ্ছিত দাগ দেয়া এবং ভাঁজ করা যাবে না।'
                    : '3. Do not make stray marks or fold the answer sheet.'}
                </p>
                <p>
                  {isBn
                    ? '৪। পরীক্ষার পরিচ্ছন্ন ও ভাঁজবিহীন উত্তরপত্র মেশিনে মূল্যায়নের জন্য অপরিহার্য।'
                    : '4. A clean, unfolded answer sheet is essential for machine evaluation.'}
                </p>
                <p>
                  {isBn
                    ? '৫। সেট কোড না লিখলে / বৃত্ত ভরাট না করলে উত্তরপত্র বাতিল হবে।'
                    : '5. Failure to write or bubble the Set Code will result in cancellation.'}
                </p>
              </div>

              {/* Neutral Verification Note (no Divo branding) */}
              <div
                className="text-center text-[9px] font-bold mt-4 leading-[1.4]"
                style={{ color: MAGENTA_PRIMARY }}
              >
                <div>
                  {isBn
                    ? 'জমা দেয়ার পূর্বে রোল নম্বর, রেজিস্ট্রেশন নম্বর ও সেট কোড যাচাই করুন।'
                    : 'Verify Roll Number, Registration Number & Set Code before submission.'}
                </div>
              </div>

              {/* Side vertical form serial number */}
              <div
                className="absolute -right-[16px] bottom-8 text-[7px] text-neutral-500 font-mono tracking-wider"
                style={{ transform: 'rotate(-90deg)' }}
              >
                10128891
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Corner Alignment Marks */}
      <div className="flex items-end justify-between pt-1">
        <div className="w-[15px] h-[15px] bg-neutral-800 shrink-0" />
        <div className="w-[15px] h-[15px] bg-neutral-800 shrink-0" />
      </div>
    </div>
  );
};
