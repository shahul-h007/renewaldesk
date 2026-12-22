// Synthetic requests only. The workspace fixture provides the local app and auth service.
import assert from 'node:assert/strict';

export async function checkWelcome(browser, app, origin) {
  assert.equal(app, 'http://localhost:3013');
  assert.equal(origin, 'http://127.0.0.1:54489');
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      baseURL: app,
      viewport: { width, height: width < 500 ? 844 : 900 },
    });
    page.setDefaultTimeout(9000);
    let registrations = 0;
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === app) return route.continue();
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/auth/v1/authorize')
        return route.fulfill({ contentType: 'text/plain', body: 'Local OAuth handoff' });
      if (url.pathname === '/auth/v1/signup' && req.method() === 'POST') {
        registrations++;
        return route.fulfill({
          json: {
            id: 'sample-user',
            email: 'sample@example.invalid',
            aud: 'authenticated',
            user_metadata: {},
          },
        });
      }
      return route.continue();
    });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const capture = async (name) => {
      await page.evaluate(() => document.fonts.ready.then(() => true));
      if (process.env.RD_QA_CAPTURE)
        await page.screenshot({
          path: process.env.RD_QA_CAPTURE + '/' + name + '-' + width + '.png',
          fullPage: true,
        });
    };
    try {
      await page.goto('/');
      await capture('home');
      if (width === 390) {
        await button('Open menu').click();
        await page.getByRole('navigation').getByText('SmartTags').waitFor();
        await page.keyboard.press('Escape');
        await button('Open menu').waitFor();
      }
      const calendar = page.getByRole('slider', { name: 'Rotate the desk calendar' });
      await calendar.press('ArrowRight');
      assert.equal(await calendar.getAttribute('aria-valuenow'), '1');
      await button('Reset view').click();
      await page.getByRole('button', { name: /Priya/ }).click();
      await page.getByText(/Hi Priya, your filter replacement/).waitFor();
      await button('Try this follow-up').click();
      await page.getByText(/Hi Priya, this is Clear Water Care/).waitFor();
      await button('Simulate completed job').click();
      await page.getByText('Next service due 24 September').waitFor();
      await button('Replay example').click();
      await page.getByRole('slider', { name: 'Extra bookings from reminders' }).press('Home');
      assert.equal(await page.locator('output').textContent(), '₹0');
      assert.equal(
        await page.getByRole('link', { name: 'Try a sample SmartTag' }).getAttribute('href'),
        '/demo/smarttags',
      );
      await page.goto('/login?error=auth_callback_failed');
      await page.getByRole('alert').getByText(/Sign-in didn’t finish/).waitFor();
      await page.goto('/login?redirectTo=%2Fcustomers');
      await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
      await capture('login');
      assert.equal(
        await page.getByRole('link', { name: 'Forgot password?' }).getAttribute('href'),
        '/forgot-password',
      );
      await button('Show password').click();
      assert.equal(await page.locator('[name=password]').getAttribute('type'), 'text');
      await button('Hide password').click();
      await page.getByRole('link', { name: 'Create an account' }).click();
      await page.getByRole('heading', { name: 'Create your account' }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('redirectTo'), '/customers');
      await capture('signup');
      await page.locator('[name=fullName]').fill('Sample Owner');
      await page.locator('[name=email]').fill('sample@example.invalid');
      await page.locator('[name=password]').fill('local-fixture-only');
      await page.locator('[name=confirmPassword]').fill('wrong');
      await button('Create account').click();
      await page
        .getByRole('alert')
        .getByText(/Passwords do not match/)
        .waitFor();
      assert.equal(registrations, 0);
      await page.locator('[name=confirmPassword]').fill('local-fixture-only');
      await button('Create account').click();
      await page.getByRole('heading', { name: 'Confirm your email' }).waitFor();
      assert.equal(registrations, 1);
      await page.getByRole('link', { name: 'Back to sign in' }).click();
      await button('Continue with Google').click();
      await page.waitForURL(origin + '/auth/v1/authorize**');
      const params = new URL(page.url()).searchParams;
      assert.equal(params.get('provider'), 'google');
      const callback = new URL(params.get('redirect_to'));
      assert.equal(callback.origin + callback.pathname, app + '/auth/callback');
      assert.equal(callback.searchParams.get('next'), '/customers');
      assert.deepEqual(errors, []);
      console.log('Passed interactive home, sign-up confirmation and Google handoff', width);
    } finally {
      await page.close();
    }
  }
}
