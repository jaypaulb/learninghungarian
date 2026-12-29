FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.10.2 /uv /usr/local/bin/uv

WORKDIR /app
ENV UV_PYTHON_DOWNLOADS=never HF_HUB_OFFLINE=1
# Without a number torch starts a thread for every core of the host.
ENV OMP_NUM_THREADS=4

# Made first: ADD would give folders it creates the mode of the files, which nobody but root can open.
RUN mkdir -p models/letters models/phones
# The models at fixed versions, 1.3 GB each. Before the rest, so that nothing below downloads them again.
ARG LETTERS=https://huggingface.co/jonatasgrosman/wav2vec2-large-xlsr-53-hungarian/resolve/2bd0786e71cad097c4e6ce9b3e45b40c74ad8f37
ARG PHONES=https://huggingface.co/facebook/wav2vec2-xlsr-53-espeak-cv-ft/resolve/2c733782da5604684829819a5eb744c193fe9398
ADD --chmod=644 --checksum=sha256:9ab6510ff7c1c59ff751c63047eba527956df889284321f87a73cbf322012932 ${LETTERS}/pytorch_model.bin models/letters/
ADD --chmod=644 --checksum=sha256:4388dcd3842a6a64eafb76c83189675214eb21671ff4729a70d77e4fe7b56f7b ${LETTERS}/config.json models/letters/
ADD --chmod=644 --checksum=sha256:7643e88d614b21855951b295328866543dae9a030b4d44d9bce74c1d9d10f811 ${LETTERS}/vocab.json models/letters/
ADD --chmod=644 --checksum=sha256:04366b6c8d24099ef313cf02f0e58d26f5dddfda16edbfc8eb2c713d94a9f551 ${PHONES}/pytorch_model.bin models/phones/
ADD --chmod=644 --checksum=sha256:4609fb49b7e1d28aecb2840da1926c40bd915bc6f1120a940afacf7159bbfb13 ${PHONES}/config.json models/phones/
ADD --chmod=644 --checksum=sha256:d732ab2456c0c017930001dc9af0b41b3b93d25b2eb9740bf9d925508d7d87d0 ${PHONES}/vocab.json models/phones/

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-cache
COPY app.py judge.py limits.json ./

RUN useradd --system --uid 10001 pron
USER pron
RUN cat models/*/config.json models/*/vocab.json > /dev/null && test -r models/letters/pytorch_model.bin -a -r models/phones/pytorch_model.bin

EXPOSE 8002
HEALTHCHECK --interval=10s --timeout=5s --start-period=120s \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8002/health', timeout=4)"]
CMD [".venv/bin/uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8002", "--no-access-log"]
