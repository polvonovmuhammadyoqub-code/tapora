import assert from 'node:assert/strict';

const labels = [
  {
    language: 'uz', register: 'Roʻyxatdan oʻtish', heading: 'Biznes hisobini yaratish',
    email: 'Elektron pochta', password: 'Parol', submit: 'Hisob yaratish',
    limited: 'Email yuborish limiti tugadi.',
  },
  {
    language: 'en', register: 'Register', heading: 'Create a business account',
    email: 'Email address', password: 'Password', submit: 'Create account',
    limited: 'The email sending limit has been reached.',
  },
  {
    language: 'ru', register: 'Регистрация', heading: 'Создать бизнес-аккаунт',
    email: 'Эл. почта', password: 'Пароль', submit: 'Создать аккаунт',
    limited: 'Достигнут лимит отправки писем.',
  },
];

export async function verifySignupEmailLimit(browser, origin) {
  const context = await browser.newContext();
  try {
    let attempts = 0;
    let admitSignup = false;
    await context.route((url) => ['/auth/v1/signup', '/auth/v1/resend'].includes(url.pathname), async (route) => {
      const headers = {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': '*',
      };
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
        return;
      }
      if (admitSignup && new URL(request.url()).pathname === '/auth/v1/signup') {
        await route.fulfill({ headers, json: { id: 'c1bbab0a-82d8-49e6-ab19-df271141ce62' } });
        return;
      }
      const json = ++attempts === 1
        ? { msg: 'email rate limit exceeded' }
        : { error_code: 'over_email_send_rate_limit', msg: 'Synthetic mail quota rejection' };
      await route.fulfill({ status: 429, headers, json });
    });

    const page = await context.newPage();
    await page.goto(origin + '/merchant/');
    for (const lang of labels) {
      if (lang.language !== 'uz') await page.getByRole('button', { name: lang.language.toUpperCase(), exact: true }).first().click();
      await page.getByRole('button', { name: lang.register, exact: true }).click();
      await page.getByRole('heading', { name: lang.heading }).waitFor();
      await page.getByLabel(lang.email, { exact: true }).fill(`signup-${lang.language}@tapora.test`);
      await page.getByLabel(lang.password, { exact: true }).fill('Synthetic-password-27!');
      await page.getByRole('button', { name: lang.submit, exact: true }).click();
      await page.getByText(lang.limited, { exact: false }).waitFor();
      assert.equal(await page.getByText('email rate limit exceeded', { exact: true }).count(), 0);
    }

    admitSignup = true;
    await page.getByRole('button', { name: 'EN', exact: true }).first().click();
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.getByText('Verification email sent.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Resend verification email', exact: true }).click();
    await page.getByText('The email sending limit has been reached.', { exact: false }).waitFor();
    assert.equal(attempts, 4);
    console.log(`PASS ${browser.browserType().name()} signup and resend email-rate feedback in the business workspace`);
  } finally {
    await context.close();
  }
}
