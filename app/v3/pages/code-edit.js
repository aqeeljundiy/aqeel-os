// A write belongs to the bytes the editor accepted, never to a later thumbnail or background read.
const update = () => Error('Update Code on the project computer before editing files.');
export async function fileCheck(api, projectId, path) {
  const x = await api('/files?' + new URLSearchParams({ projectId, check: path }));
  if (x.safety !== 1 || !(x.revision === null || x.revision)) throw update();
  return x.revision;
}
export async function newFile(api, projectId, path, body) {
  if (await fileCheck(api, projectId, path) !== null) throw Error(path + ' already exists. Choose another name.');
  return api(body.data === undefined ? '/file' : '/asset', { projectId, path, ...body, expected: null });
}
export function fileEdit(api, projectId, path, source) {
  const read = () => api('/file?' + new URLSearchParams({ projectId, path }));
  return {
    async expected() {
      if (source?.revision === null) {
        if (await fileCheck(api, projectId, path) !== null) throw Error(path + ' changed. Read the file again.');
        return null;
      }
      if (source?.revision) return source.revision;
      // A save may only answer {saved:true}. Only accept a new revision for the exact text we sent.
      const disk = await read();
      if (!disk.revision) throw update();
      if (disk.content !== source?.content) throw Error(path + ' changed. Read the file again.');
      return disk.revision;
    },
    async save(content) {
      const expected = await this.expected(), r = await api('/file', { projectId, path, content, expected });
      source = { content, revision: r.revision || undefined }; return r;
    },
  };
}
// Keep the draft in its editor. Reading the other copy must not silently turn a second Save into an overwrite.
export function readAgain(A, field, api, projectId, path, accept) {
  const note = document.createElement('div'), b = document.createElement('button');
  b.type = 'button'; b.className = 'btn'; b.textContent = 'Read again';
  note.className = 'file-changed'; note.hidden = true; note.setAttribute('role', 'alert');
  note.append('The file changed. Your edits are still here.', b);
  field.closest('.dialog').querySelector('.dialog-acts').before(note);
  b.onclick = () => A.act(b, async () => {
    const disk = await api('/file?' + new URLSearchParams({ projectId, path }));
    if (!field.isConnected || !await A.confirm({ title: 'Use the copy on the computer?', body: 'This replaces your unsaved text.', yes: 'Use this copy', no: 'Keep my text', list: [['doc', disk.content || 'Empty file']] })) return;
    if (!field.isConnected) return;
    accept(disk); field.value = disk.content; note.hidden = true; field.focus();
  });
  return e => { if (!/changed|read .*again/i.test(e.message)) throw e; note.hidden = false; return false; };
}
