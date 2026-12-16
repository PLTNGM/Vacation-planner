/**
 * Демо-уведомления шапки. По умолчанию непрочитанных нет — счётчик в шапке
 * не показывается; список доступен по нажатию на колокольчик.
 */
export type NotificationItem = {
  id: string;
  title: string;
  description: string;
  time: string;
};

/** Число непрочитанных уведомлений по умолчанию. */
export const mockUnreadNotifications = 0;

export const mockNotifications: NotificationItem[] = [
  {
    id: "n-intake",
    title: "Приём пожеланий до 31 октября",
    description: "166 из 214 сотрудников уже заполнили пожелания на 2027 год",
    time: "сегодня",
  },
  {
    id: "n-accounts",
    title: "12 сотрудников без учётной записи",
    description: "Создайте доступ в карточке сотрудника или при импорте",
    time: "вчера",
  },
  {
    id: "n-deadline",
    title: "Дедлайн через 12 дней",
    description: "Кампания 2027 · успейте согласовать заявки до 31 октября",
    time: "2 дня назад",
  },
];
