/**
 * @jest-environment node
 */
const ServerUser = require('../../server/models/users');

function runPreSave(doc) {
  return new Promise((resolve, reject) => {
    doc.constructor.schema.s.hooks.execPre('save', doc, [], (err) => (err ? reject(err) : resolve()));
  });
}

describe('User pre-save password hashing', () => {
  it('hashes a plaintext password', async () => {
    const user = new ServerUser({ name: 'n', actualName: 'N', email: 'n@x.edu', password: 'plain-secret' });
    await runPreSave(user);
    expect(user.password).toMatch(/^\$2[aby]\$10\$/);
    expect(await user.validatePassword('plain-secret')).toBe(true);
  });

  it('does not re-hash an existing bcrypt hash', async () => {
    const user = new ServerUser({ name: 'm', actualName: 'M', email: 'm@x.edu', password: 'first' });
    await runPreSave(user);
    const hash = user.password;
    user.password = hash;
    await runPreSave(user);
    expect(user.password).toBe(hash);
  });
});
