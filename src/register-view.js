import { field, icon } from './views.js';

// ФР 01 — поля и тексты формы регистрации. Проверку выполняет общая validateAuth.
export const registerText = {
  switchQuestion: 'Уже есть аккаунт?',
  switchLink: 'Войти',
  welcomeIcon: 'user-round-plus',
  title: 'Начнём твой семестр',
  intro: 'Создай аккаунт и освободи голову для главного.',
  submit: 'Создать аккаунт',
  passwordPlaceholder: 'От 8 до 128 символов',
  success: 'Аккаунт создан. Добро пожаловать в Семестр!',
};

export const registerNameField = () =>
  field(
    'name',
    'Как тебя зовут',
    'text',
    'Например, Алина',
    'autocomplete="given-name" maxlength="100" required',
  );

export const registerConfirmField = () =>
  field(
    'confirmPassword',
    'Повтори пароль',
    'password',
    'Ещё раз, чтобы не ошибиться',
    'autocomplete="new-password" maxlength="128" required',
  );

export const registerWelcome = () => icon(registerText.welcomeIcon);
