import React from 'react';
import type { GateQuestion, GateQuestionKind } from '../api.js';
import { t, type Locale } from '../i18n.js';

export interface GateQuestionsEditorProps {
  questions: GateQuestion[];
  onChange: (questions: GateQuestion[]) => void;
  locale: Locale;
}

const kinds: GateQuestionKind[] = ['short', 'long', 'choice'];

const kindKey: Record<GateQuestionKind, string> = {
  short: 'gateQuestionKindShort',
  long: 'gateQuestionKindLong',
  choice: 'gateQuestionKindChoice',
};

export const GateQuestionsEditor: React.FC<GateQuestionsEditorProps> = ({ questions, onChange, locale }) => {
  const update = (index: number, patch: Partial<GateQuestion>) => {
    onChange(questions.map((question, i) => (i === index ? { ...question, ...patch } : question)));
  };

  const remove = (index: number) => {
    onChange(questions.filter((_, i) => i !== index));
  };

  const add = () => {
    const nextNumber = questions.length + 1;
    onChange([
      ...questions,
      {
        id: `q${nextNumber}`,
        label: '',
        kind: 'short',
        required: false,
      },
    ]);
  };

  return (
    <div>
      {questions.map((question, index) => (
        <div
          key={`${question.id || 'question'}-${index}`}
          className="gate-question-row"
          style={{
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius)',
            padding: '0.75rem',
            marginBottom: '0.75rem',
          }}
        >
          <div className="form-group">
            <label htmlFor={`gate-question-id-${index}`} className="form-label">
              {t('gateQuestionId', locale)}
            </label>
            <input
              id={`gate-question-id-${index}`}
              type="text"
              className="form-control"
              value={question.id}
              onChange={(e) => update(index, { id: e.target.value })}
            />
          </div>

          <div className="form-group">
            <label htmlFor={`gate-question-label-${index}`} className="form-label">
              {t('gateQuestionLabel', locale)}
            </label>
            <input
              id={`gate-question-label-${index}`}
              type="text"
              className="form-control"
              value={question.label}
              onChange={(e) => update(index, { label: e.target.value })}
            />
          </div>

          <div className="form-group">
            <label htmlFor={`gate-question-kind-${index}`} className="form-label">
              {t('gateQuestionKind', locale)}
            </label>
            <select
              id={`gate-question-kind-${index}`}
              className="form-control"
              value={question.kind}
              onChange={(e) => update(index, { kind: e.target.value as GateQuestionKind })}
            >
              {kinds.map((kind) => (
                <option key={kind} value={kind}>
                  {t(kindKey[kind], locale)}
                </option>
              ))}
            </select>
          </div>

          {question.kind === 'choice' && (
            <div className="form-group">
              <label htmlFor={`gate-question-options-${index}`} className="form-label">
                {t('gateQuestionOptions', locale)}
              </label>
              <input
                id={`gate-question-options-${index}`}
                type="text"
                className="form-control"
                value={(question.options || []).join(', ')}
                onChange={(e) =>
                  update(index, {
                    options: e.target.value
                      .split(',')
                      .map((option) => option.trim())
                      .filter(Boolean),
                  })
                }
              />
            </div>
          )}

          <label className="form-checkbox-label">
            <input
              type="checkbox"
              checked={question.required}
              onChange={(e) => update(index, { required: e.target.checked })}
            />
            {t('gateQuestionRequired', locale)}
          </label>

          <div className="form-actions">
            <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(index)}>
              {t('gateRemoveQuestion', locale)}
            </button>
          </div>
        </div>
      ))}

      <button type="button" className="btn btn-secondary btn-sm" onClick={add}>
        {t('gateAddQuestion', locale)}
      </button>
    </div>
  );
};
