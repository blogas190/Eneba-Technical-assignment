package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type authRequest struct {
	Username  string `json:"username"`
	Email     string `json:"email"`
	Password  string `json:"password"`
	BirthDate string `json:"birth_date"`
	Phone     string `json:"phone_number"`
}

type authResponse struct {
	CustomerID int64  `json:"customer_id"`
	Username   string `json:"username"`
	Email      string `json:"email"`
	BirthDate  string `json:"birth_date"`
	Phone      string `json:"phone_number"`
}

func registerHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var input authRequest
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil {
			http.Error(writer, "invalid account details", http.StatusBadRequest)
			return
		}
		input.Username = strings.TrimSpace(input.Username)
		input.Email = strings.ToLower(strings.TrimSpace(input.Email))
		if len(input.Username) < 2 || !strings.Contains(input.Email, "@") || len(input.Password) < 6 {
			http.Error(writer, "username, valid email, and password of at least 6 characters are required", http.StatusBadRequest)
			return
		}

		var response authResponse
		err := database.QueryRow(request.Context(), `
			INSERT INTO customer_info (customer_id, username, password_hash, email, birth_date, phone_number, created_at)
			SELECT COALESCE(MAX(customer_id), 0) + 1, $1, $2, $3, $4, $5, NOW()
			FROM customer_info
			RETURNING customer_id, username, email, birth_date, phone_number
		`, input.Username, hashPassword(input.Password), input.Email, input.BirthDate, input.Phone).Scan(&response.CustomerID, &response.Username, &response.Email, &response.BirthDate, &response.Phone)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") {
				http.Error(writer, "an account with that username or email already exists", http.StatusConflict)
				return
			}
			http.Error(writer, "could not create account", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, response)
	}
}

func loginHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var input authRequest
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil {
			http.Error(writer, "invalid login details", http.StatusBadRequest)
			return
		}
		var response authResponse
		var passwordHash string
		err := database.QueryRow(request.Context(), `
			SELECT customer_id, username, email, COALESCE(birth_date::text, ''), COALESCE(phone_number, ''), password_hash
			FROM customer_info WHERE LOWER(email) = LOWER($1)
		`, strings.TrimSpace(input.Email)).Scan(&response.CustomerID, &response.Username, &response.Email, &response.BirthDate, &response.Phone, &passwordHash)
		if errors.Is(err, pgx.ErrNoRows) || err == nil && passwordHash != hashPassword(input.Password) {
			http.Error(writer, "invalid email or password", http.StatusUnauthorized)
			return
		}
		if err != nil {
			http.Error(writer, "could not sign in", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, response)
	}
}

func profileUpdateHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var input struct {
			CustomerID      int64  `json:"customer_id"`
			CurrentPassword string `json:"current_password"`
			Username        string `json:"username"`
			Email           string `json:"email"`
			BirthDate       string `json:"birth_date"`
			Phone           string `json:"phone_number"`
			NewPassword     string `json:"new_password"`
		}
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil || input.CustomerID == 0 {
			http.Error(writer, "invalid profile details", http.StatusBadRequest)
			return
		}
		if err := verifyCustomer(database, input.CustomerID, input.CurrentPassword); err != nil {
			http.Error(writer, "identity verification failed", http.StatusUnauthorized)
			return
		}
		passwordHash := ""
		if input.NewPassword != "" {
			if len(input.NewPassword) < 6 {
				http.Error(writer, "new password must be at least 6 characters", http.StatusBadRequest)
				return
			}
			passwordHash = hashPassword(input.NewPassword)
		}
		var response authResponse
		err := database.QueryRow(request.Context(), `UPDATE customer_info SET birth_date = NULLIF($2, ''), phone_number = NULLIF($3, ''), password_hash = CASE WHEN $4 = '' THEN password_hash ELSE $4 END WHERE customer_id = $1 RETURNING customer_id, username, email, COALESCE(birth_date::text, ''), COALESCE(phone_number, '')`, input.CustomerID, input.BirthDate, strings.TrimSpace(input.Phone), passwordHash).Scan(&response.CustomerID, &response.Username, &response.Email, &response.BirthDate, &response.Phone)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") {
				http.Error(writer, "that username or email is already in use", http.StatusConflict)
				return
			}
			http.Error(writer, "could not update profile", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, response)
	}
}

func emailUpdateHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var input struct {
			CustomerID      int64  `json:"customer_id"`
			CurrentPassword string `json:"current_password"`
			Email           string `json:"email"`
		}
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil || input.CustomerID == 0 || !strings.Contains(input.Email, "@") {
			http.Error(writer, "a valid email is required", http.StatusBadRequest)
			return
		}
		if err := verifyCustomer(database, input.CustomerID, input.CurrentPassword); err != nil {
			http.Error(writer, "identity verification failed", http.StatusUnauthorized)
			return
		}
		var response authResponse
		err := database.QueryRow(request.Context(), `UPDATE customer_info SET email = $2 WHERE customer_id = $1 RETURNING customer_id, username, email, COALESCE(birth_date::text, ''), COALESCE(phone_number, '')`, input.CustomerID, strings.ToLower(strings.TrimSpace(input.Email))).Scan(&response.CustomerID, &response.Username, &response.Email, &response.BirthDate, &response.Phone)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") {
				http.Error(writer, "that email is already in use", http.StatusConflict)
				return
			}
			http.Error(writer, "could not update email", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, response)
	}
}

func passwordUpdateHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var input struct {
			CustomerID      int64  `json:"customer_id"`
			CurrentPassword string `json:"current_password"`
			NewPassword     string `json:"new_password"`
		}
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil || input.CustomerID == 0 {
			http.Error(writer, "invalid password details", http.StatusBadRequest)
			return
		}
		if len(input.NewPassword) < 6 {
			http.Error(writer, "new password must be at least 6 characters", http.StatusBadRequest)
			return
		}
		if err := verifyCustomer(database, input.CustomerID, input.CurrentPassword); err != nil {
			http.Error(writer, "identity verification failed", http.StatusUnauthorized)
			return
		}
		if _, err := database.Exec(request.Context(), "UPDATE customer_info SET password_hash = $2 WHERE customer_id = $1", input.CustomerID, hashPassword(input.NewPassword)); err != nil {
			http.Error(writer, "could not update password", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, map[string]string{"message": "password updated"})
	}
}

func hashPassword(password string) string {
	digest := sha256.Sum256([]byte(password))
	return hex.EncodeToString(digest[:])
}
