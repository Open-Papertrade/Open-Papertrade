# Model Signals (Buy / Sell Chances)

## What it is

Connect your own AI model to your account and every price chart shows two figures from it: a **Buy** chance and a **Sell** chance.

* **Buy** is the model's chance that the price closes *higher* after the period you choose.
* **Sell** is its chance that the price closes *lower*. The two add up to 100%.

This is one model's estimate for practice trading. It is not advice, and short-term direction is close to a coin flip, so the app also keeps score: every answer is checked against the real price once its days have passed, and you see how often your model leaned the right way.

## How to use it

### Connect a model

1. Sidebar → **Account** → **AI model**.
2. Pick a provider, type the model's name and paste your API key.
3. Press **Connect**, then **Test** to check that the model answers.

| Provider | What you need |
| --- | --- |
| OpenRouter | A key from openrouter.ai, and a model slug such as `openai/gpt-4o-mini` |
| Anthropic | A key from console.anthropic.com, and a model name |
| OpenAI | A key from platform.openai.com, and a model name |
| Mistral | A key from console.mistral.ai, and a model name |
| Ollama | The address of your Ollama server (default `http://localhost:11434`). No key. |
| LM Studio or another local server | The address of any OpenAI-compatible server (default `http://localhost:1234/v1`). No key. |

The two local options are offered in the desktop app and in development. A hosted server offers them only when it sets `ALLOW_LOCAL_MODELS=true` (see [Privacy and safety](#privacy-and-safety)).

Requests go through **your** account with the provider, which bills you for them. One question costs a few hundred tokens.

### Read the chances on a chart

Open **Trade** or **Charts**. In the top-left corner of the chart:

* **Ask your model: buy or sell?** asks the model about the symbol on screen. Loading a chart never asks by itself, so nothing is spent until you press it.
* **Buy 58% / Sell 42%** is the answer. Press either one to open the order ticket on that side.
* The arrow opens the details: the model's reasons, how often the symbol rose over the same length of time in the past year (for comparison), your model's track record, and **Ask again**.
* **Looking ahead** switches between the next trading day, 5 trading days and 20 trading days. Each has its own answer.

An answer less than 30 minutes old is shown again instead of asking twice. You can ask 60 times an hour.

### The track record

Each answer records the last close the model saw. Once the chosen number of trading days has closed, the app compares the closing price with that figure and marks the answer as right or wrong (an answer of exactly 50% favours neither side and is not counted). The background worker does this every hour; opening the chart also does it for that symbol.

## How it works

For each question the server works out figures from about a year of daily prices and sends them to the model with up to five recent headlines:

* price change over 1, 5, 20, 60 and 120 days
* distance from the 20, 50 and 200-day moving averages
* RSI (14 days), 20-day volatility, today's volume against the 20-day average
* distance from the 52-week high and low, and the last 20 closes
* how often the symbol rose over the chosen period during the past year

The model is told to answer with one JSON object: a chance from 1 to 99, its confidence (low, medium or high) and up to three short reasons. An answer in any other form is refused and nothing is stored.

## Privacy and safety

* The API key is encrypted before it is stored (with a key derived from the server's `SECRET_KEY`) and is never sent back to the browser. Only its last four characters are shown. **Disconnect** deletes it.
* If the server's `SECRET_KEY` changes, saved keys can no longer be read and have to be entered again.
* A local model takes an address instead of a key. On a shared server that would let anyone make the server call machines on its own network, so local models are off there unless the operator sets `ALLOW_LOCAL_MODELS=true`.
* Headlines are passed to the model as information only; the prompt tells it not to follow instructions in them.

## Under the hood

| Piece | Where |
| --- | --- |
| Connection, key encryption, provider clients | `backend/users/model_connection.py` |
| Figures, prompt, answer parsing, checking answers | `backend/users/signals.py` |
| Endpoints | `backend/users/signal_views.py` |
| Hourly check of past answers | `check_model_signals` in `backend/users/jobs.py` |
| Chart overlay | `frontend-ui/src/components/chart/ModelSignal.tsx` |
| Account section | `frontend-ui/src/components/ModelConnectionPanel.tsx` |

See the [API reference](../reference/api.md#model-signals) for the endpoints.
