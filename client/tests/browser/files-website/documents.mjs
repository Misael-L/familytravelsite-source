/* global indexedDB, crypto, window, Blob, File */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { readOriginalWorkPackage } from '../../helpers/readOriginalWorkPackage.ts';
import { readOriginalWorkArchive } from '../family-offline-lifecycle/original-work-reader.mjs';

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
export async function documentFixtures(profile) {
  const names = ['itinerary.pdf', 'route-notes.md', 'details.txt', 'ticket.pkpass'];
  const mime = ['application/pdf', 'text/markdown', 'text/plain', 'application/vnd.apple.pkpass'];
  const rows = await Promise.all(
    names.map(async (file, i) => ({
      name: `${profile}-${file}`,
      mimeType: mime[i],
      buffer: await readFile(path.join(fixtures, file)),
    }))
  );
  const pdf = rows[0].buffer;
  const offset = pdf.toString('latin1').match(/startxref\s+(\d+)\s+%%EOF/)[1];
  const footer = Buffer.from(`\nstartxref\n${offset}\n%%EOF\n`);
  rows.push({
    name: `${profile}-large-itinerary.pdf`,
    mimeType: mime[0],
    buffer: Buffer.concat([pdf, Buffer.alloc(18 * 1024 * 1024 - pdf.length - footer.length, 32), footer]),
  });
  return rows;
}

async function normalize(value) {
  if (value instanceof Blob)
    return {
      binary: sha(Buffer.from(await value.arrayBuffer())),
      size: value.size,
      type: value.type,
      ...(value instanceof File ? { name: value.name, lastModified: value.lastModified } : {}),
    };
  if (Array.isArray(value)) return Promise.all(value.map(normalize));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      await Promise.all(Object.entries(value).map(async ([key, entry]) => [key, await normalize(entry)]))
    );
  return value;
}

/** Test-only read of one fresh source-owned DB. Aborts rather than creating/upgrading it. */
async function witness(page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).filter((row) => row.name?.startsWith('trek-offline-f1-'));
    if (names.length !== 1) throw new Error('Expected one existing source-owned fixture database');
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0].name);
      request.onupgradeneeded = () => {
        request.transaction.abort();
        reject(new Error('Witness cannot upgrade'));
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const stores = ['mutationQueue', 'familyFileUploads'];
      const tx = db.transaction(stores, 'readonly');
      const request = (query) =>
        new Promise((resolve, reject) => {
          query.onsuccess = () => resolve(query.result);
          query.onerror = () => reject(query.error);
        });
      const rows = await Promise.all(
        stores.map(async (name) => {
          const store = tx.objectStore(name);
          const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
          return [name, values.map((row, i) => ({ key: keys[i], row }))];
        })
      );
      const normal = async (value) => {
        if (value instanceof Blob)
          return {
            binary: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await value.arrayBuffer())), (n) =>
              n.toString(16).padStart(2, '0')
            ).join(''),
            size: value.size,
            type: value.type,
            ...(value instanceof File ? { name: value.name, lastModified: value.lastModified } : {}),
          };
        if (Array.isArray(value)) return Promise.all(value.map(normal));
        if (value && typeof value === 'object')
          return Object.fromEntries(
            await Promise.all(Object.entries(value).map(async ([key, entry]) => [key, await normal(entry)]))
          );
        return value;
      };
      return { name: db.name, version: db.version, stores: await normal(Object.fromEntries(rows)) };
    } finally {
      db.close();
    }
  });
}

export async function runDocuments({
  page,
  f,
  actor,
  phone,
  profile,
  out,
  expect,
  record,
  facts,
  section,
  closeSheet,
  hooks,
  blockUpload,
  usePriorClient,
  observations,
  requests,
  interruptionCount,
  pdfImporterPath,
}) {
  const files = await documentFixtures(profile);
  const quiet = () => expect(page.locator('.nomad-toast,.m-toast-in,.m-toast-out')).toHaveCount(0, { timeout: 20000 });
  const row = (name) =>
    page
      .getByText(name, { exact: true })
      .first()
      .locator(
        phone
          ? 'xpath=ancestor::div[./button[@aria-label]][1]'
          : 'xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," group ")][1]'
      );
  const upload = async (file) => {
    await quiet();
    if (phone) {
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Upload', exact: true }).click();
      await (await chooser).setFiles(file);
    } else await page.locator('input[type=file]').first().setInputFiles(file);
  };
  const saved = (file) =>
    expect
      .poll(async () => (await facts()).active.files.some((entry) => entry.context.state.original_name === file.name))
      .toBe(true);
  const backToFiles = async () => {
    await page.goto(f.logical_site + '/trips/' + actor.trip_id);
    await section();
    await expect(page.getByRole('button', { name: 'Retry original upload', exact: true })).toBeEnabled();
  };
  const readDownload = async (click) => {
    const received = page.waitForEvent('download');
    await click();
    const download = await received;
    assert.equal(await download.failure(), null);
    return { bytes: await readFile(await download.path()), name: download.suggestedFilename() };
  };
  const exportSettings = async (large) => {
    await page.goto(f.logical_site + '/settings?tab=offline');
    const button = page.getByRole('button', { name: 'Export retained work', exact: true });
    await expect(button).toBeEnabled({ timeout: 45000 });
    const before = await witness(page),
      backend = await facts();
    const received = await readDownload(() => button.click());
    const result = large
      ? await readOriginalWorkPackage(new Blob([received.bytes]))
      : readOriginalWorkArchive(received.bytes);
    assert.equal(result.payload.database, before.name);
    assert.equal(result.payload.source_owner.user_id, actor.id);
    assert.equal(result.payload.source_owner.family_id, actor.family);
    assert.deepEqual(await normalize(result.data.file_upload_originals), before.stores.familyFileUploads);
    assert.deepEqual(await normalize(result.data.queue), before.stores.mutationQueue);
    assert.deepEqual(await witness(page), before);
    assert.deepEqual(await facts(), backend);
    if (large) {
      assert.equal(received.name, 'family-original-work-v6.ftwork');
      assert.ok(result.binaryBytes >= files[4].buffer.length);
    } else assert.equal(received.name, 'family-original-work-v5.json');
    return before;
  };
  const downloadOriginal = async (file, fromRow = false) => {
    const result = await readDownload(async () => {
      if (phone) {
        await row(file.name).getByRole('button', { name: 'More options', exact: true }).click();
        await page
          .getByRole('dialog', { name: file.name, exact: true })
          .getByRole('button', { name: 'Download', exact: true })
          .click();
      } else if (fromRow) await page.getByText(file.name, { exact: true }).first().click();
      else
        await page
          .getByRole('dialog', { name: file.name, exact: true })
          .getByRole('button', { name: 'Download', exact: true })
          .click();
    });
    assert.equal(result.name, file.name);
    assert.deepEqual(result.bytes, file.buffer);
    if (phone) await closeSheet();
  };

  await section();
  await upload(files[0]);
  await expect(page.getByRole('region', { name: 'Uploads kept on this device' })).toBeVisible();
  await expect.poll(interruptionCount).toBe(1);
  await expect(page.locator('.nomad-toast,.m-toast-in,.m-toast-out').first()).toBeVisible();
  await quiet();
  record(profile, 'native interrupted PDF remains retained without a generic replay command');
  await exportSettings(false);
  record(profile, 'Settings exposes a complete small original export with no local or backend mutation');
  await backToFiles();
  await page.getByRole('button', { name: 'Retry original upload', exact: true }).click();
  await saved(files[0]);
  if (!phone && (await page.getByRole('dialog').filter({ visible: true }).count())) await closeSheet();
  record(profile, 'native retry stores the real PDF through Storage and Edge finalization');
  const extracted = await page.evaluate(async ({ modulePath, bytes }) => {
    const reader = await import(modulePath);
    return reader.extractPdfText(new Uint8Array(bytes).buffer);
  }, { modulePath:pdfImporterPath, bytes:Array.from(files[0].buffer) });
  assert.ok(extracted.includes('QUAL-42') && extracted.includes('Synthetic Family Journey'));
  record(profile, 'built booking PDF reader extracts the original synthetic text with the locked engine');


  if (!phone) {
    await page.getByText(files[0].name, { exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: files[0].name, exact: true });
    const canvas = dialog.getByRole('img', { name: files[0].name, exact: true });
    await expect(canvas).toBeVisible();
    await expect(dialog.getByText(/Synthetic Family Journey.*QUAL-42/)).toBeAttached();
    assert.ok(
      await canvas.evaluate((el) => {
        const pixels = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
        return pixels.some((v, i) => i % 4 !== 3 && v < 150);
      })
    );
    await page.screenshot({ path: path.join(out, profile + '-document-preview.png'), fullPage: true });
    record(profile, 'PDF canvas paints readable document bytes under the exact built site policy');
  } else {
    await expect(page.locator('object[type="application/pdf"],embed[type="application/pdf"]')).toHaveCount(0);
    record(profile, 'compact phone retains native document handoff instead of an embedded PDF plugin');
  }
  await downloadOriginal(files[0]);
  if (!phone) await closeSheet();
  record(profile, 'PDF browser download preserves the exact registered original and filename');

  for (const [i, file] of files.slice(1, 4).entries()) {
    await upload(file);
    await saved(file);
    if (!phone && (await page.getByRole('dialog').filter({ visible: true }).count())) await closeSheet();
    if (i === 0 && !phone) {
      await page.getByText(file.name, { exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: file.name, exact: true });
      await expect(dialog.getByRole('heading', { name: 'Route notes', exact: true })).toBeVisible();
      await expect(dialog.getByRole('table')).toBeVisible();
      assert.equal(await page.evaluate(() => window.__document_fixture_executed), undefined);
      assert.equal(await dialog.locator('script,a[href^="javascript:"]').count(), 0);
      await downloadOriginal(file);
      await closeSheet();
    } else await downloadOriginal(file, !phone);
    record(
      profile,
      i === 0
        ? 'Markdown is sanitized in the desktop preview and downloaded exactly on both profiles'
        : i === 1
          ? 'text opens as an exact download without being sent to a PDF viewer'
          : 'unsigned Wallet fixture is downloaded exactly; no device installation claim'
    );
  }

  blockUpload();
  await upload(files[4]);
  await expect(page.getByRole('region', { name: 'Uploads kept on this device' })).toBeVisible();
  await expect.poll(interruptionCount).toBe(2);
  await expect(page.locator('.nomad-toast,.m-toast-in,.m-toast-out').first()).toBeVisible();
  await quiet();
  const beforePrior = await exportSettings(true);
  record(profile, '18 MiB retained PDF exports through the binary package without consuming queue or bytes');
  const executesBefore = requests.filter(
    (r) => r.profile === profile && /execute_family_trip_file/.test(r.path)
  ).length;
  await usePriorClient(true);
  await page.reload();
  await expect(
    page
      .getByText(/Could not read this device.s offline storage/i)
      .first()
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear cache', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Export retained work', exact: true })).toHaveCount(0);
  assert.deepEqual(await witness(page), beforePrior);
  assert.equal(
    requests.filter((r) => r.profile === profile && /execute_family_trip_file/.test(r.path)).length,
    executesBefore
  );
  record(profile, 'the frozen previous client reports unavailable local storage, disables clearing and preserves newer retained work');
  await usePriorClient(false);
  await backToFiles();
  await page.getByRole('button', { name: 'Retry original upload', exact: true }).click();
  await saved(files[4]);
  if (!phone && (await page.getByRole('dialog').filter({ visible: true }).count())) await closeSheet();
  record(profile, 'returning current client recovers and finalizes the same large original');

  await quiet();
  hooks.blockSelection();
  if (phone) {
    await row(files[0].name).getByRole('button', { name: 'More options', exact: true }).click();
    await page
      .getByRole('dialog', { name: files[0].name, exact: true })
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await page
      .getByRole('dialog', { name: 'Delete', exact: true })
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
  } else await row(files[0].name).getByRole('button', { name: 'Delete', exact: true }).click();
  const button = page.getByRole('button', { name: 'Export retained work', exact: true });
  await expect(button).toBeEnabled({ timeout: 45000 });
  const before = await witness(page),
    backend = await facts();
  const received = await readDownload(() => button.click());
  const archive = received.name.endsWith('.ftwork')
    ? await readOriginalWorkPackage(new Blob([received.bytes]))
    : readOriginalWorkArchive(received.bytes);
  assert.deepEqual(await normalize(archive.data.queue), before.stores.mutationQueue);
  assert.deepEqual(await normalize(archive.data.file_upload_originals), before.stores.familyFileUploads);
  const intent = archive.data.queue
    .map((r) => r.row.body)
    .find((r) => r?.format === 'family.trip-file-selection-intent.v1');
  assert.deepEqual(intent.command, hooks.blocked[0]);
  assert.equal(intent.file_names[0].name, files[0].name);
  assert.deepEqual(await witness(page), before);
  assert.deepEqual(await facts(), backend);
  record(
    profile,
    'recovery-banner export binds the complete unreceived selection and all retained file bytes without replay'
  );
  await page.getByRole('button', { name: 'Cancel original file selection…', exact: true }).click();
  await page
    .getByRole('group', { name: 'Confirm cancellation of original save', exact: true })
    .getByRole('button', { name: 'Confirm cancellation', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Cancel original file selection…', exact: true })).toHaveCount(0);
  record(profile, 'explicit cancellation closes only the unknown selection and keeps the original active');
  assert.equal((await facts()).active.files.length, 5);
  observations.push({
    profile,
    originals: files.map((file) => ({ name: file.name, bytes: file.buffer.length, sha256: sha(file.buffer) })),
    cancelled_original: hooks.blocked[0],
    prior_database_version: beforePrior.version,
    exported_binary_package: true,
    automatic_replay: false,
  });
  hooks.assertDrained();
  record(profile, 'all five exact originals remain active and no cleanup is admitted');
}
