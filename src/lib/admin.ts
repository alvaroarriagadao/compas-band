/** La cuenta que administra Compás: ve el panel de administración y el cancionero dentro de la app. */
export const ADMIN_EMAIL = 'alvaro.arriagada101@gmail.com'
export const isAdminEmail = (email?: string | null) => !!email && email.toLowerCase() === ADMIN_EMAIL
