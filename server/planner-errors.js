export function fail(status, message, errors) {
  return Object.assign(new Error(message), { plannerStatus: status, errors });
}
export function checkBody(body, validate) {
  const errors = validate(body || {});
  if (Object.keys(errors).length) throw fail(422, 'Проверьте заполненные поля.', errors);
}
