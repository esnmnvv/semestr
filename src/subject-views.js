import { escape, icon } from './views.js';
import { SUBJECT_COLORS } from './validation.js';
import { alertBox, colorMark, fieldError, input, plural, saveFooter } from './planner-views.js';

// ФР 02 — предметы: карточки, форма с палитрой цветов и запрет удаления предмета с заданиями.
export const subjectBlockedText = (subject) =>
  `У предмета «${escape(subject.name)}» есть ${plural(subject.task_count)}. Сначала перенеси задания в другой свой предмет или удали их.`;

export function subjectsView(subjects) {
  return `<div class="page-heading planner-heading"><div><h1>Мои предметы</h1><p>Всё, что изучаешь в этом семестре.</p></div><button class="btn btn-primary" data-planner-action="new-subject">${icon('plus')} Добавить предмет</button></div>
    ${
      subjects.length
        ? `<div class="collection-meta"><span>${plural(subjects.length, ['предмет', 'предмета', 'предметов'])}</span><span>Твой учебный набор</span></div><div class="subject-grid">${subjects
            .map(
              (subject) => `<article class="subject-card">
      <div class="subject-card-top"><span class="subject-book">${colorMark(subject.color, 'subject-color-block')}${icon('book-open')}</span><div class="card-actions"><button class="icon-button" data-planner-action="edit-subject" data-id="${subject.id}" aria-label="Изменить предмет ${escape(subject.name)}">${icon('pencil')}</button><button class="icon-button" data-planner-action="delete-subject" data-id="${subject.id}" aria-label="Удалить предмет ${escape(subject.name)}">${icon('trash-2')}</button></div></div>
      <h2>${escape(subject.name)}</h2><p class="subject-teacher">${icon('user-round')}<span>${escape(subject.teacher)}</span></p><div class="subject-card-footer"><span>${plural(subject.task_count)}</span><button type="button" data-planner-action="new-task" data-subject="${subject.id}" class="subject-task-button" aria-label="Добавить задание по предмету ${escape(subject.name)}">${icon('plus')} Задание</button></div></article>`,
            )
            .join('')}</div>`
        : `<div class="planner-empty"><span class="empty-symbol">${icon('library-big')}</span><h2>Сначала — твои предметы</h2><p>Добавь название и преподавателя.<br>Потом к предмету можно будет прикреплять задания.</p><button class="btn btn-primary" data-planner-action="new-subject">${icon('plus')} Добавить первый предмет</button></div>`
    }
    <div class="collection-footnote">${icon('info')} Цвет помогает узнавать предметы в списке заданий.</div>`;
}

export function subjectForm(subject) {
  const colors = [...SUBJECT_COLORS];
  const color = subject?.color || colors[0].value;
  if (!colors.some((c) => c.value.toLowerCase() === color.toLowerCase()))
    colors.push({ value: color, label: 'Текущий цвет' });
  return `<form id="subject-form" novalidate>${alertBox}${input('name', 'Название предмета', subject?.name || '', 'placeholder="Например, Базы данных" required')}${input('teacher', 'Преподаватель', subject?.teacher || '', 'placeholder="Имя и фамилия преподавателя" required')}<fieldset class="color-field"><legend>Цвет предмета</legend><div class="color-choices">${colors.map((c) => `<label class="color-choice"><input type="radio" name="color" value="${c.value}" ${c.value.toLowerCase() === color.toLowerCase() ? 'checked' : ''}><span>${colorMark(c.value)}</span><span class="visually-hidden">${c.label}</span></label>`).join('')}</div>${fieldError('color')}<p class="field-help">Один цвет для предмета и всех его заданий.</p></fieldset>${saveFooter(subject ? 'Сохранить изменения' : 'Добавить предмет')}</form>`;
}
