export function respondToRequestError(error, _req, res, next) {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.too.large' || error.type === 'entity.parse.failed')
    return res
      .status(400)
      .json({ message: 'Не удалось прочитать запрос. Проверьте введённые данные.' });
  console.error('Request failed:', error.code || error.name);
  res.status(503).json({
    message: 'Не удалось связаться с базой данных. Ваши поля сохранены — попробуйте ещё раз.',
  });
}
