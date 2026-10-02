// check-frontend-env garante que o runtime env do frontend (env.js) nunca
// exponha segredo ao navegador.
//
// Contexto: o docker-entrypoint do frontend reescreve /env.js em runtime com
// um allowlist de variáveis VITE_*. Tudo ali é público POR DEFINIÇÃO — URLs,
// flags, versão e a ANON key do Supabase (JWT role=anon, cujo acesso continua
// limitado pelas políticas RLS). O segredo real (service_role) nunca pode
// chegar a esse arquivo.
//
// O check valida três camadas de defesa:
//  1. o allowlist do entrypoint só contém chaves públicas — falha se entrar
//     chave com token/secret/password/service_role/internal (e a única chave
//     que pode terminar em _KEY é VITE_SUPABASE_ANON_KEY);
//  2. o entrypoint mantém o guard que RECUSA subir quando a chave recebida é
//     um JWT com role != anon, e o guard de fail-fast para as variáveis
//     obrigatórias (sem ele, a imagem serve env.js vazio e o app cai nos
//     defaults de build — erro silencioso);
//  3. nenhum serviço de frontend dos compose (docker-compose.yml,
//     docker-compose.prod.yml, docker-compose.beta.yml, etc.) injeta variável
//     com nome de segredo, e o source do frontend não referencia
//     service_role.
//
// Usage:
//
//	go run ./scripts/check-frontend-env -root ../..
//
// Exit codes: 0 ok, 1 violação, 2 erro de uso/IO.
package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// keyListRe extrai a lista do allowlist (`keys="..."`) do entrypoint.
var keyListRe = regexp.MustCompile(`keys="([^"]+)"`)

// requiredListRe extrai a lista das variáveis obrigatórias.
var requiredListRe = regexp.MustCompile(`required_keys="([^"]+)"`)

// forbiddenNameRe é o padrão que nenhuma chave do allowlist pode casar.
var forbiddenNameRe = regexp.MustCompile(`(?i)(secret|token|password|private|service_role|internal)`)

// anonKeyOnlyRe permite que a ÚNICA chave com sufixo _KEY seja a anon key.
var keySuffixRe = regexp.MustCompile(`(?i)KEY$`)

// supabaseAllowedKeys é a lista fechada de chaves relacionadas a credencial
// que podem aparecer no bundle (a anon key do Supabase).
var supabaseAllowedKeys = map[string]bool{
	"VITE_SUPABASE_ANON_KEY": true,
}

// guardRefusalRe exige os dois guards no entrypoint: o que recusa JWT com role
// != anon e o fail-fast de variáveis obrigatórias.
var guardRefusalRe = regexp.MustCompile(`nao e a chave anon`)
var guardRequiredRe = regexp.MustCompile(`recusando subir`)

// composeServiceEnvRe captura, dentro do bloco de um serviço de frontend, as
// variáveis injetadas via `environment:`.
var composeServiceRe = regexp.MustCompile(`(?m)^  (?:toka-frontend|toca-frontend)(?:-next)?:`)
var composeNextServiceRe = regexp.MustCompile(`(?m)^  [a-z][a-z0-9_-]*:`)
var envEntryRe = regexp.MustCompile(`(?m)^\s*-\s*([A-Z][A-Z0-9_]*)\s*=.*$`)

// frontendServiceEnvNames devolve o mapa de nomes de variáveis injetadas nos
// blocos `environment:` dos serviços de frontend de um arquivo compose.
func frontendServiceEnvNames(path string) (map[string]string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	content := string(data)
	out := map[string]string{}
	for _, m := range composeServiceRe.FindAllStringIndex(content, -1) {
		start := m[0]
		rest := content[start:]
		end := len(rest)
		if n := composeNextServiceRe.FindStringIndex(rest[3:]); n != nil {
			end = 3 + n[0]
		}
		block := rest[:end]
		envIdx := strings.Index(block, "environment:")
		if envIdx < 0 {
			continue
		}
		envBlock := block[envIdx:]
		// bloco termina no primeiro campo top-level do serviço (2 espaços + nome)
		if n := regexp.MustCompile(`(?m)^  [a-z][a-z0-9_-]*:`).FindStringIndex(envBlock[12:]); n != nil {
			envBlock = envBlock[:12+n[0]]
		}
		for _, em := range envEntryRe.FindAllStringSubmatch(envBlock, -1) {
			out[em[1]] = path
		}
	}
	return out, nil
}

func main() {
	root := flag.String("root", ".", "raiz do repositório")
	flag.Parse()

	entrypoint := filepath.Join(*root, "toka", "docker-entrypoint.sh")
	data, err := os.ReadFile(entrypoint)
	if err != nil {
		fmt.Fprintf(os.Stderr, "entrypoint não legível: %v\n", err)
		os.Exit(2)
	}
	content := string(data)

	violations := []string{}

	// 1. Allowlist: só chaves públicas.
	if m := keyListRe.FindStringSubmatch(content); m != nil {
		for _, key := range strings.Fields(m[1]) {
			if forbiddenNameRe.MatchString(key) {
				violations = append(violations, fmt.Sprintf("entrypoint keys: %q parece segredo (padrão %s)", key, forbiddenNameRe))
			}
			if keySuffixRe.MatchString(key) && !supabaseAllowedKeys[key] {
				violations = append(violations, fmt.Sprintf("entrypoint keys: %q termina em KEY e não é a anon key do Supabase", key))
			}
		}
	} else {
		violations = append(violations, "entrypoint: allowlist `keys=\"...\"` não encontrada")
	}

	// 2. Guards obrigatórios no entrypoint.
	if !guardRefusalRe.MatchString(content) {
		violations = append(violations, "entrypoint: guard que recusa JWT com role != anon não encontrado")
	}
	if !guardRequiredRe.MatchString(content) {
		violations = append(violations, "entrypoint: guard fail-fast de variáveis obrigatórias não encontrado")
	}

	// 3a. Fonte do frontend não pode referenciar service_role.
	serviceRoleRe := regexp.MustCompile(`(?i)service_role`)
	for _, dir := range []string{
		filepath.Join(*root, "toka", "src"),
		filepath.Join(*root, "toka", "public"),
		filepath.Join(*root, "toka", "index.html"),
	} {
		info, statErr := os.Stat(dir)
		if statErr != nil {
			continue
		}
		if !info.IsDir() {
			b, _ := os.ReadFile(dir)
			if serviceRoleRe.Match(b) {
				violations = append(violations, fmt.Sprintf("%s: referência a service_role no bundle do frontend", dir))
			}
			continue
		}
		_ = filepath.Walk(dir, func(path string, d os.FileInfo, walkErr error) error {
			if walkErr != nil {
				return nil
			}
			if d.IsDir() {
				switch d.Name() {
				case "node_modules", "dist", ".git":
					return filepath.SkipDir
				}
				return nil
			}
			if !strings.HasSuffix(path, ".ts") && !strings.HasSuffix(path, ".tsx") {
				return nil
			}
			b, readErr := os.ReadFile(path)
			if readErr != nil {
				return readErr
			}
			if serviceRoleRe.Match(b) {
				violations = append(violations, fmt.Sprintf("%s: referência a service_role no bundle do frontend", path))
			}
			return nil
		})
	}

	// 3b. Compose: serviço de frontend não injeta segredo.
	composeFiles := []string{
		filepath.Join(*root, "docker-compose.yml"),
		filepath.Join(*root, "docker-compose.prod.yml"),
		filepath.Join(*root, "docker-compose.beta.yml"),
		filepath.Join(*root, "docker-compose.test.yml"),
		filepath.Join(*root, "docker-compose.hostinger-build.yml"),
	}
	for _, f := range composeFiles {
		names, envErr := frontendServiceEnvNames(f)
		if envErr != nil {
			fmt.Fprintf(os.Stderr, "compose não legível (%s): %v\n", f, envErr)
			os.Exit(2)
		}
		for name, where := range names {
			if forbiddenNameRe.MatchString(name) {
				violations = append(violations, fmt.Sprintf("%s: variável %q injetada no frontend parece segredo", where, name))
			}
			if keySuffixRe.MatchString(name) && !supabaseAllowedKeys[name] {
				violations = append(violations, fmt.Sprintf("%s: variável %q termina em KEY e não é a anon key do Supabase", where, name))
			}
		}
	}

	if len(violations) > 0 {
		fmt.Println("check-frontend-env: violações")
		for _, v := range violations {
			fmt.Println("  -", v)
		}
		os.Exit(1)
	}
	fmt.Println("check-frontend-env: ok (allowlist pública, guards presentes, sem segredo no frontend)")
}
