import { expect, type Locator, type Page } from '@playwright/test'

// Account actions and workspace selection live in the sidebar footer.
export function accountToggle(page: Page): Locator {
  return page.getByRole('button', { name: /^Account:/, includeHidden: true })
}

export async function openAccountMenu(page: Page): Promise<Locator> {
  const toggle = accountToggle(page)
  await expect(toggle).toBeAttached()
  if (!await toggle.isVisible()) await page.getByRole('button', { name: 'Menu', exact: true }).click()
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  const panel = page.getByRole('group', { name: 'Account' })
  await expect(panel).toBeVisible()
  return panel
}

export async function closeAccountMenu(page: Page): Promise<void> {
  const toggle = accountToggle(page)
  if ((await toggle.getAttribute('aria-expanded')) === 'true') await page.keyboard.press('Escape')
  const drawer = page.getByRole('button', { name: 'Menu', exact: true })
  if (await drawer.isVisible() && await drawer.getAttribute('aria-expanded') === 'true') await drawer.click()
}

/** The workspace switcher, opened for use. */
export async function workspacePicker(page: Page): Promise<Locator> {
  const picker = page.getByLabel('Workspace', { exact: true })
  await expect(picker).toBeAttached()
  await openAccountMenu(page)
  await picker.focus()
  return picker
}

export async function selectWorkspace(page: Page, id: string): Promise<void> {
  await (await workspacePicker(page)).selectOption(id)
}

export async function signOut(page: Page): Promise<void> {
  await openAccountMenu(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
}
