# Lens Framework

Small security tools for one workflow: watch, find, extract, report.

**Live: https://shenanigo.github.io/lens/**

| Tool | What it does | Open |
| --- | --- | --- |
| ThreatLens | CTI feed aggregator with a filter for your stack and a status per feed | [open](https://threatlens-pied.vercel.app/) · [source](https://github.com/shenanigo/threatlens) |
| LogLens | Triage for IIS, Apache and Nginx access logs | [open](https://shenanigo.github.io/lens/log/) · [source](log/) |
| IOCLens | Extracts and validates indicators, exports for Defender, KQL or Word | [open](https://shenanigo.github.io/lens/ioc/) · [source](ioc/) |
| SyntaxLens | Syntax highlighting that survives the paste into Word | [open](https://shenanigo.github.io/lens/syntax/) · [source](syntax/) |

LogLens, IOCLens and SyntaxLens run entirely in your browser. ThreatLens loads its feeds through a server function.

## Run locally

No build step:

```sh
git clone https://github.com/shenanigo/lens
cd lens
python3 -m http.server
```

Then open http://localhost:8000.

## Tests

The IOCLens extraction has tests that run on every push:

```sh
node --test tests/ioc.test.mjs
```

## License

[MIT](LICENSE). `highlight.js` in `syntax/` has its own [BSD 3-Clause license](syntax/highlight.LICENSE).
