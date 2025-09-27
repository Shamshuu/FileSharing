// Minimal DataChannel loopback test
(function minimalDataChannelTest() {
    const pc1 = new RTCPeerConnection();
    const pc2 = new RTCPeerConnection();
    let channel = pc1.createDataChannel('test');
    channel.onopen = () => {
        console.log('[Test] DataChannel open');
        channel.send('hello');
    };
    channel.onclose = () => {
        console.log('[Test] DataChannel closed');
    };
    channel.onerror = (e) => {
        console.error('[Test] DataChannel error:', e);
    };
    pc2.ondatachannel = (event) => {
        const ch = event.channel;
        ch.onopen = () => {
            console.log('[Test] Receiver DataChannel open');
        };
        ch.onmessage = (e) => {
            console.log('[Test] Receiver got message:', e.data);
        };
        ch.onclose = () => {
            console.log('[Test] Receiver DataChannel closed');
        };
        ch.onerror = (e) => {
            console.error('[Test] Receiver DataChannel error:', e);
        };
    };
    pc1.onicecandidate = (e) => {
        if (e.candidate) pc2.addIceCandidate(e.candidate);
    };
    pc2.onicecandidate = (e) => {
        if (e.candidate) pc1.addIceCandidate(e.candidate);
    };
    pc1.createOffer().then(offer => {
        return pc1.setLocalDescription(offer).then(() => offer);
    }).then(offer => {
        return pc2.setRemoteDescription(offer);
    }).then(() => {
        return pc2.createAnswer();
    }).then(answer => {
        return pc2.setLocalDescription(answer).then(() => answer);
    }).then(answer => {
        return pc1.setRemoteDescription(answer);
    });
})();

document.addEventListener('DOMContentLoaded', () => {
    const sectionsWrapper = document.querySelector('.sections');
    const sections = document.querySelectorAll('.section');

    // --- Modal Expansion/Collapse Logic ---
    sections.forEach(section => {
        section.addEventListener('click', function (event) {
            if (event.target.closest('.closeBtn') || document.querySelector('.section.expanded')) {
                return;
            }
            this.classList.add('expanded');
            this.classList.add('is-on-top');
            sectionsWrapper.classList.add('modal-active');
        });

        const closeBtn = section.querySelector('.closeBtn');
        closeBtn.addEventListener('click', function (event) {
            event.stopPropagation();
            const sectionToClose = this.closest('.section');
            sectionToClose.classList.remove('expanded');
            sectionsWrapper.classList.remove('modal-active');
            setTimeout(() => {
                sectionToClose.classList.remove('is-on-top');
            }, 400);
        });
    });

    // --- NEW: Generic File Preview & Upload Logic ---
    const fileInput = document.getElementById('file-input');
    const uploadBtn = document.getElementById('upload-btn');
    const filePreview = document.getElementById('file-preview');

    // Helper function to format file size into KB, MB, GB, etc.
    function formatBytes(bytes, decimals = 2) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }

    // Ensure all required elements exist
    if (fileInput && uploadBtn && filePreview) {
        let selectedFile = null;
        let uploadCode = null;
        
        function generateSixDigitCode() {
            return Math.floor(100000 + Math.random() * 900000).toString();
        }

        fileInput.addEventListener('change', function () {
            const file = this.files[0]; // Get the first file selected
            selectedFile = file;

            if (file) {
                // Populate the preview area with the file's metadata
                filePreview.innerHTML = `
                    <p><strong>File Name:</strong> ${file.name}</p>
                    <p><strong>File Size:</strong> ${formatBytes(file.size)}</p>
                    <p><strong>File Type:</strong> ${file.type || 'Unknown'}</p>
                `;
                // Show the preview area and the upload button
                filePreview.style.display = 'block';
                uploadBtn.style.display = 'inline-block';
            } else {
                // If no file is selected, hide the preview and button
                filePreview.style.display = 'none';
                uploadBtn.style.display = 'none';
            }
        });

        // Helper to show a code modal (no session type)
        function showCodeModal(code) {
            filePreview.innerHTML += `<p><strong>Share this code with receiver:</strong> <span id="upload-code">${code}</span></p>`;
        }

        uploadBtn.addEventListener('click', async function () {
            if (!selectedFile) {
                alert('Please select a file first.');
                return;
            }
            uploadCode = generateSixDigitCode();
            showCodeModal(uploadCode);
            filePreview.innerHTML += `<p>Uploading file...</p>`;
            // Prepare form data
            const formData = new FormData();
            formData.append('file', selectedFile);
            formData.append('code', uploadCode);
            try {
                const response = await fetch('/api/upload', {
                    method: 'POST',
                    body: formData
                });
                if (response.ok) {
                    filePreview.innerHTML += `<p style="color:#b3ffb3">File uploaded! Waiting for receiver to download...</p>`;
                } else {
                    filePreview.innerHTML += `<p style="color:#ffb3b3">Upload failed: ${await response.text()}</p>`;
                }
            } catch (err) {
                filePreview.innerHTML += `<p style="color:#ffb3b3">Upload error: ${err}</p>`;
            }
        });
    }

    // --- Receiver Flow ---
    const receiveCodeInput = document.getElementById('receive-code-input');
    const receiveBtn = document.getElementById('receive-btn');
    const receiveStatus = document.getElementById('receive-status');

    if (receiveCodeInput && receiveBtn && receiveStatus) {
        receiveBtn.addEventListener('click', async function () {
            const code = receiveCodeInput.value.trim();
            if (!/^[0-9]{6}$/.test(code)) {
                receiveStatus.innerHTML = '<span style="color:#ffb3b3">Please enter a valid 6-digit code.</span>';
                return;
            }
            receiveStatus.innerHTML = 'Downloading...';
            try {
                const response = await fetch(`/api/download?code=${code}`);
                if (!response.ok) {
                    receiveStatus.innerHTML = `<span style="color:#ffb3b3">Download failed: ${await response.text()}</span>`;
                    return;
                }
                // Try to get filename from header
                let filename = 'downloaded_file';
                const disposition = response.headers.get('Content-Disposition');
                if (disposition && disposition.indexOf('filename=') !== -1) {
                    filename = disposition.split('filename=')[1].replace(/"/g, '');
                }
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                }, 100);
                receiveStatus.innerHTML = `<span style="color:#b3ffb3">File downloaded: ${filename}</span>`;
            } catch (err) {
                receiveStatus.innerHTML = `<span style="color:#ffb3b3">Download error: ${err}</span>`;
            }
        });
    }
});


