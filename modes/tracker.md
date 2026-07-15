# Modo: tracker — Tracker de Aplicaciones

Lee y muestra `data/applications.md`.

**Formato del tracker:**
```markdown
| # | Fecha | Empresa | Rol | Score | Estado | PDF | Report |
```

Estados posibles (ver `templates/states.yml`): `Evaluated` → `Applied` → `Responded` → `Interview` → `Offer` / `Rejected` / `Discarded` / `SKIP`

- `Applied` = el candidato envió su candidatura
- `Responded` = Un recruiter/empresa contactó y el candidato respondió (inbound)
- El contacto proactivo del candidato (outbound, ej: LinkedIn power move) no tiene estado propio -- registrar en la columna Notes sin cambiar el Estado.

Si el usuario pide actualizar un estado, editar la fila correspondiente.

Mostrar también estadísticas:
- Total de aplicaciones
- Por estado
- Score promedio
- % con PDF generado
- % con report generado
