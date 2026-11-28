// Client helper for the admin screens: uploads one file through /api/upload and
// tells the admin why it failed instead of failing silently.
export async function uploadAdminFile(file, token) {
  const formData = new FormData();
  formData.append('file', file);
  const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
  try {
    const res = await fetch('/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: formData });
    // The body may not be JSON (for example a platform error page).
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.url) return data.url;
    alert(`Upload failed for "${file.name}" (${sizeMb} MB): ${data.error || `server returned status ${res.status}`}`);
  } catch (e) {
    alert(`Upload failed for "${file.name}" (${sizeMb} MB): ${e.message || 'network error'}`);
  }
  return null;
}
