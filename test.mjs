import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const filePath = `file:///${path.resolve(__dirname, 'index.html').replace(/\\/g, '/')}`;

let passed = 0;
let failed = 0;

function log(icon, msg) {
  console.log(`  ${icon} ${msg}`);
}

async function assert(name, condition) {
  if (condition) {
    passed++;
    log('\x1b[32mPASS\x1b[0m', name);
  } else {
    failed++;
    log('\x1b[31mFAIL\x1b[0m', name);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage();

  await page.goto(filePath);

  // Clear all items from Supabase before tests
  await page.evaluate(async () => {
    const { data } = await window.supabase.from('shopping_items').select('id');
    if (data && data.length > 0) {
      await window.supabase.from('shopping_items').delete().in('id', data.map(i => i.id));
    }
  });
  await page.reload();
  await page.waitForTimeout(1500);

  console.log('\n========================================');
  console.log('  Shopping List App - Automated Tests');
  console.log('========================================\n');

  // ─── TEST 1: Initial state ───
  console.log('[Test 1] Initial State');
  const emptyMsg = await page.textContent('.empty');
  await assert('Empty message is shown', emptyMsg === 'No items yet.');
  const countText = await page.textContent('#count');
  await assert('Count is empty', countText.trim() === '');

  // ─── TEST 2: Add items ───
  console.log('\n[Test 2] Add Items');

  // Add via button click
  await page.fill('#itemInput', 'Milk');
  await page.click('.input-row button');
  await page.waitForTimeout(1000);
  let items = await page.$$('li');
  await assert('Added "Milk" via button click', items.length === 1);

  // Add via Enter key
  await page.fill('#itemInput', 'Eggs');
  await page.press('#itemInput', 'Enter');
  await page.waitForTimeout(1000);
  items = await page.$$('li');
  await assert('Added "Eggs" via Enter key', items.length === 2);

  // Add third item
  await page.fill('#itemInput', 'Bread');
  await page.press('#itemInput', 'Enter');
  await page.waitForTimeout(1000);
  items = await page.$$('li');
  await assert('Added "Bread" (total 3 items)', items.length === 3);

  // Verify item names
  const texts = await page.$$eval('li .text', els => els.map(el => el.textContent));
  await assert('Items display correct names', texts[0] === 'Milk' && texts[1] === 'Eggs' && texts[2] === 'Bread');

  // Verify count
  const countAfterAdd = await page.textContent('#count');
  await assert('Count shows "0/3 completed"', countAfterAdd.trim() === '0/3 completed');

  // Empty input should not add item
  await page.fill('#itemInput', '   ');
  await page.press('#itemInput', 'Enter');
  await page.waitForTimeout(1000);
  items = await page.$$('li');
  await assert('Empty input does not add item', items.length === 3);

  // ─── TEST 3: Check/Uncheck items ───
  console.log('\n[Test 3] Check/Uncheck Items');

  // Check first item
  await page.click('li:nth-child(1) .checkbox');
  await page.waitForTimeout(1000);
  let firstLi = await page.$('li:nth-child(1)');
  let hasChecked = await firstLi.evaluate(el => el.classList.contains('checked'));
  await assert('First item is checked', hasChecked);

  const countAfterCheck1 = await page.textContent('#count');
  await assert('Count shows "1/3 completed"', countAfterCheck1.trim() === '1/3 completed');

  // Check second item
  await page.click('li:nth-child(2) .checkbox');
  await page.waitForTimeout(1000);
  const countAfterCheck2 = await page.textContent('#count');
  await assert('Count shows "2/3 completed"', countAfterCheck2.trim() === '2/3 completed');

  // Uncheck first item
  await page.click('li:nth-child(1) .checkbox');
  await page.waitForTimeout(1000);
  firstLi = await page.$('li:nth-child(1)');
  hasChecked = await firstLi.evaluate(el => el.classList.contains('checked'));
  await assert('First item is unchecked after toggle', !hasChecked);

  const countAfterUncheck = await page.textContent('#count');
  await assert('Count shows "1/3 completed"', countAfterUncheck.trim() === '1/3 completed');

  // ─── TEST 4: Delete items ───
  console.log('\n[Test 4] Delete Items');

  // Delete second item (Eggs - which is checked)
  await page.click('li:nth-child(2) .delete');
  await page.waitForTimeout(1000);
  items = await page.$$('li');
  await assert('Deleted item (2 items remain)', items.length === 2);

  const remainingTexts = await page.$$eval('li .text', els => els.map(el => el.textContent));
  await assert('Remaining items are "Milk" and "Bread"', remainingTexts[0] === 'Milk' && remainingTexts[1] === 'Bread');

  const countAfterDelete = await page.textContent('#count');
  await assert('Count shows "0/2 completed"', countAfterDelete.trim() === '0/2 completed');

  // ─── TEST 5: Supabase persistence ───
  console.log('\n[Test 5] Supabase Database Persistence');

  // Reload and verify persistence from database
  await page.reload();
  await page.waitForTimeout(1500);
  items = await page.$$('li');
  await assert('Items persist after page reload (from Supabase)', items.length === 2);

  const textsAfterReload = await page.$$eval('li .text', els => els.map(el => el.textContent));
  await assert('Item names persist correctly', textsAfterReload[0] === 'Milk' && textsAfterReload[1] === 'Bread');

  // ─── TEST 6: Delete all items ───
  console.log('\n[Test 6] Delete All Items');

  await page.click('li:nth-child(1) .delete');
  await page.waitForTimeout(1000);
  await page.click('li:nth-child(1) .delete');
  await page.waitForTimeout(1000);

  const emptyMsgFinal = await page.$('.empty');
  await assert('Empty message shown after all deleted', emptyMsgFinal !== null);

  // ─── TEST 7: XSS Prevention ───
  console.log('\n[Test 7] XSS Prevention');

  await page.fill('#itemInput', '<script>alert("xss")</script>');
  await page.press('#itemInput', 'Enter');
  await page.waitForTimeout(1000);
  const rawHtml = await page.$eval('li .text', el => el.innerHTML);
  await assert('HTML is escaped (XSS prevention)', !rawHtml.includes('<script>'));

  // ─── Summary ───
  console.log('\n========================================');
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log('========================================\n');

  await page.waitForTimeout(2000);
  await browser.close();

  process.exit(failed > 0 ? 1 : 0);
})();
